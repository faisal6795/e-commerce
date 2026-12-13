import { desc, eq, sql } from "drizzle-orm"
import { Hono } from "hono"
import { FLAGS, FLAG_KEYS, createStoreSchema, inviteAdminSchema, isFlagKey, setFlagSchema, setStoreStatusSchema } from "@ecom/shared"
import { destroyAllSessions, prepareToken } from "../auth/service"
import { requireStaff } from "../auth/middleware"
import { getDb, isUniqueViolation, schema } from "../db"
import type { AppEnv } from "../env"
import { emails, sendEmail } from "../lib/email"
import { clearFlagCache, loadFlags } from "../lib/flags"
import { body, fail } from "../lib/http"

export const superadmin = new Hono<AppEnv>()
superadmin.use("*", requireStaff("superadmin"))

superadmin.get("/stores", async (c) => {
  const db = getDb(c.env.DB)
  const rows = await db
    .select({
      id: schema.stores.id,
      slug: schema.stores.slug,
      name: schema.stores.name,
      status: schema.stores.status,
      createdAt: schema.stores.createdAt,
      admins: sql<number>`(select count(*) from staff s where s.store_id = ${schema.stores.id})`,
      customers: sql<number>`(select count(*) from customers u where u.store_id = ${schema.stores.id})`,
    })
    .from(schema.stores)
    .orderBy(desc(schema.stores.createdAt))
  return c.json({ stores: rows })
})

/** Creates the store and its first admin in one atomic batch, then emails the invite. */
superadmin.post("/stores", body(createStoreSchema), async (c) => {
  const { name, slug, adminEmail, adminName } = c.req.valid("json")
  const db = getDb(c.env.DB)
  const storeId = crypto.randomUUID()
  const adminId = crypto.randomUUID()
  const { token, stmt } = await prepareToken(db, c.env.SESSION_SECRET, "invite", "staff", adminId)
  try {
    await db.batch([
      db.insert(schema.stores).values({ id: storeId, slug, name }),
      db.insert(schema.orderCounters).values({ storeId }),
      db.insert(schema.staff).values({ id: adminId, storeId, email: adminEmail, name: adminName, role: "admin", passwordHash: "!" }),
      stmt,
    ])
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "conflict", "That store address or admin email is already in use")
    throw e
  }
  await sendEmail(c.env, { to: adminEmail, ...emails.invite(name, adminName, `${c.env.APP_URL}/admin/accept-invite?token=${token}`) })
  return c.json({ store: { id: storeId, slug, name, status: "active" } }, 201)
})

superadmin.patch("/stores/:id/status", body(setStoreStatusSchema), async (c) => {
  const db = getDb(c.env.DB)
  const [row] = await db.update(schema.stores).set({ status: c.req.valid("json").status, updatedAt: Date.now() }).where(eq(schema.stores.id, c.req.param("id"))).returning()
  if (!row) return fail(c, 404, "not_found", "Store not found")
  return c.json({ store: row })
})

superadmin.post("/stores/:id/admins", body(inviteAdminSchema), async (c) => {
  const db = getDb(c.env.DB)
  const [store] = await db.select().from(schema.stores).where(eq(schema.stores.id, c.req.param("id"))).limit(1)
  if (!store) return fail(c, 404, "not_found", "Store not found")
  const { email, name } = c.req.valid("json")
  const adminId = crypto.randomUUID()
  const { token, stmt } = await prepareToken(db, c.env.SESSION_SECRET, "invite", "staff", adminId)
  try {
    await db.batch([db.insert(schema.staff).values({ id: adminId, storeId: store.id, email, name, role: "admin", passwordHash: "!" }), stmt])
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "conflict", "That email is already in use")
    throw e
  }
  await sendEmail(c.env, { to: email, ...emails.invite(store.name, name, `${c.env.APP_URL}/admin/accept-invite?token=${token}`) })
  return c.json({ admin: { id: adminId, email, name } }, 201)
})

superadmin.get("/stores/:id/admins", async (c) => {
  const rows = await getDb(c.env.DB)
    .select({ id: schema.staff.id, email: schema.staff.email, name: schema.staff.name, status: schema.staff.status, pending: sql<boolean>`${schema.staff.passwordHash} = '!'` })
    .from(schema.staff)
    .where(eq(schema.staff.storeId, c.req.param("id")))
  return c.json({ admins: rows })
})

superadmin.patch("/admins/:id/status", body(setStoreStatusSchema), async (c) => {
  const db = getDb(c.env.DB)
  const [row] = await db.update(schema.staff).set({ status: c.req.valid("json").status, updatedAt: Date.now() }).where(eq(schema.staff.id, c.req.param("id"))).returning({ id: schema.staff.id, role: schema.staff.role })
  if (!row || row.role !== "admin") return fail(c, 404, "not_found", "Admin not found")
  if (c.req.valid("json").status === "suspended") await destroyAllSessions(db, "staff", row.id)
  return c.json({ ok: true })
})

/** Flags for one store: registry + effective value + whether a store override exists. */
superadmin.get("/stores/:id/flags", async (c) => {
  const storeId = c.req.param("id")
  const db = getDb(c.env.DB)
  const [store] = await db.select({ id: schema.stores.id }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1)
  if (!store) return fail(c, 404, "not_found", "Store not found")
  const flags = await loadFlags(c.env.DB, storeId)
  return c.json({ flags: FLAG_KEYS.map((key) => ({ key, label: FLAGS[key].label, default: FLAGS[key].default, enabled: flags[key] })) })
})

superadmin.put("/stores/:id/flags/:key", body(setFlagSchema), async (c) => {
  const storeId = c.req.param("id")
  const key = c.req.param("key")
  if (!isFlagKey(key)) return fail(c, 404, "not_found", "Unknown feature")
  const db = getDb(c.env.DB)
  const [store] = await db.select({ id: schema.stores.id }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1)
  if (!store) return fail(c, 404, "not_found", "Store not found")
  const { enabled } = c.req.valid("json")
  const actor = c.get("staff").id
  await db.batch([
    db
      .insert(schema.storeFeatureFlags)
      .values({ storeId, key, enabled, updatedBy: actor })
      .onConflictDoUpdate({ target: [schema.storeFeatureFlags.storeId, schema.storeFeatureFlags.key], set: { enabled, updatedBy: actor, updatedAt: Date.now() } }),
    db.insert(schema.auditLog).values({ storeId, actorType: "staff", actorId: actor, action: "flag.set", entity: "feature_flag", entityId: key, meta: { enabled } }),
  ])
  clearFlagCache(storeId)
  return c.json({ key, enabled })
})
