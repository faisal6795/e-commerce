import { deleteCookie, setCookie } from "hono/cookie"
import { Hono } from "hono"
import { customerStatusSchema, viewStoreSchema } from "@ecom/shared"
import { requireStaff, VIEW_STORE_COOKIE } from "../auth/middleware"
import { destroyAllSessions, issueToken } from "../auth/service"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { emails, sendEmail } from "../lib/email"
import { body, fail } from "../lib/http"
import { eq } from "drizzle-orm"

/** Platform-wide tools. Every route here is superadmin-only; nothing is scoped to a store unless it says so. */
export const superadminTools = new Hono<AppEnv>()
superadminTools.use("*", requireStaff("superadmin"))

const like = (q: string | undefined) => (q?.trim() ? `%${q.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null)

/** Choose which store the admin screens act on. The id is validated; the cookie is only honoured for superadmins. */
superadminTools.post("/view-store", body(viewStoreSchema), async (c) => {
  const [store] = await getDb(c.env.DB).select().from(schema.stores).where(eq(schema.stores.id, c.req.valid("json").storeId)).limit(1)
  if (!store) return fail(c, 404, "not_found", "Store not found")
  setCookie(c, VIEW_STORE_COOKIE, store.id, { httpOnly: true, secure: c.env.APP_URL.startsWith("https://"), sameSite: "Lax", path: "/", maxAge: 8 * 3600 })
  await c.env.DB.prepare("INSERT INTO audit_log (id, store_id, actor_type, actor_id, action, entity, entity_id, created_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), store.id, "staff", c.get("staff").id, "superadmin.enter_store", "store", store.id, Date.now()).run()
  return c.json({ store: { id: store.id, name: store.name, slug: store.slug } })
})
superadminTools.post("/exit-store", (c) => { deleteCookie(c, VIEW_STORE_COOKIE, { path: "/" }); return c.json({ ok: true }) })

superadminTools.get("/overview", async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM stores) stores, (SELECT COUNT(*) FROM stores WHERE status = 'suspended') suspended, (SELECT COUNT(*) FROM staff WHERE role = 'admin') admins,
            (SELECT COUNT(*) FROM customers) customers, (SELECT COUNT(*) FROM orders WHERE status IN ('paid','processing','shipped','delivered')) orders,
            (SELECT COALESCE(SUM(total_paise),0) FROM orders WHERE status IN ('paid','processing','shipped','delivered')) revenue,
            (SELECT COUNT(*) FROM orders WHERE status = 'cancelled' AND razorpay_payment_id IS NOT NULL) refunds`,
  ).first()
  return c.json({ overview: r })
})

superadminTools.get("/customers", async (c) => {
  const q = like(c.req.query("q")), store = c.req.query("store") || null
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.status, u.created_at, s.name store_name, s.slug store_slug,
       (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id AND o.status IN ('paid','processing','shipped','delivered')) orders
     FROM customers u JOIN stores s ON s.id = u.store_id
     WHERE (?1 IS NULL OR u.store_id = ?1) AND (?2 IS NULL OR u.name LIKE ?2 ESCAPE '\\' OR u.email LIKE ?2 ESCAPE '\\') ORDER BY u.created_at DESC LIMIT 100`,
  ).bind(store, q).all<Record<string, unknown>>()
  return c.json({ customers: results.map((r) => ({ id: r.id, name: r.name, email: r.email, status: r.status, joinedAt: r.created_at, storeName: r.store_name, storeSlug: r.store_slug, orders: r.orders })) })
})

/** Block a buyer (signs them out everywhere) or unblock them. */
superadminTools.patch("/customers/:id/status", body(customerStatusSchema), async (c) => {
  const { status } = c.req.valid("json")
  const u = await c.env.DB.prepare("SELECT id, store_id FROM customers WHERE id = ?").bind(c.req.param("id")).first<{ id: string; store_id: string }>()
  if (!u) return fail(c, 404, "not_found", "Customer not found")
  await c.env.DB.prepare("UPDATE customers SET status = ?, updated_at = ? WHERE id = ?").bind(status, Date.now(), u.id).run()
  if (status === "blocked") await destroyAllSessions(getDb(c.env.DB), "customer", u.id)
  await c.env.DB.prepare("INSERT INTO audit_log (id, store_id, actor_type, actor_id, action, entity, entity_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), u.store_id, "staff", c.get("staff").id, `customer.${status}`, "customer", u.id, "{}", Date.now()).run()
  return c.json({ status })
})

superadminTools.get("/orders", async (c) => {
  const store = c.req.query("store") || null, status = c.req.query("status") || null
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.number, o.email, o.status, o.total_paise, o.created_at, s.name store_name, s.slug store_slug, (o.status = 'cancelled' AND o.razorpay_payment_id IS NOT NULL) needs_refund
     FROM orders o JOIN stores s ON s.id = o.store_id
     WHERE o.status != 'pending' AND (?1 IS NULL OR o.store_id = ?1) AND (?2 IS NULL OR (?2 = 'refund' AND o.status = 'cancelled' AND o.razorpay_payment_id IS NOT NULL) OR o.status = ?2)
     ORDER BY o.created_at DESC LIMIT 100`,
  ).bind(store, status).all<Record<string, unknown>>()
  return c.json({ orders: results.map((r) => ({ id: r.id, number: r.number, email: r.email, status: r.status, totalPaise: r.total_paise, createdAt: r.created_at, storeName: r.store_name, storeSlug: r.store_slug, needsRefund: r.needs_refund === 1 })) })
})

superadminTools.get("/audit", async (c) => {
  const before = Number(c.req.query("before")) || Date.now() + 1, store = c.req.query("store") || null
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.action, a.entity, a.meta, a.created_at, a.actor_type, st.name actor, s.name store_name
     FROM audit_log a LEFT JOIN staff st ON st.id = a.actor_id AND a.actor_type = 'staff' LEFT JOIN stores s ON s.id = a.store_id
     WHERE a.created_at < ?1 AND (?2 IS NULL OR a.store_id = ?2) ORDER BY a.created_at DESC LIMIT 50`,
  ).bind(before, store).all<Record<string, unknown>>()
  return c.json({ entries: results.map((r) => ({ id: r.id, action: r.action, entity: r.entity, meta: r.meta ? JSON.parse(r.meta as string) : null, at: r.created_at, actor: r.actor ?? (r.actor_type === "system" ? "System" : "Unknown"), store: r.store_name ?? "Platform" })), next: results.length === 50 ? results[49].created_at : null })
})

/** Emails an admin a password-reset link (they choose the new password; the superadmin never sees it). */
superadminTools.post("/admins/:id/reset-password", async (c) => {
  const db = getDb(c.env.DB)
  const [a] = await db.select().from(schema.staff).where(eq(schema.staff.id, c.req.param("id"))).limit(1)
  if (!a || a.role !== "admin") return fail(c, 404, "not_found", "Admin not found")
  const token = await issueToken(db, c.env.SESSION_SECRET, "reset_password", "staff", a.id)
  await sendEmail(c.env, { to: a.email, ...emails.resetPassword("Admin", a.name, `${c.env.APP_URL}/admin/reset-password?token=${token}`) })
  return c.json({ ok: true })
})
