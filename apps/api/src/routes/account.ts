import { and, desc, eq, sql } from "drizzle-orm"
import { Hono } from "hono"
import { MAX_SAVED_ADDRESSES, changePasswordSchema, savedAddressSchema, updateProfileSchema, type OrderDetailDto, type OrderSummaryDto, type SavedAddressDto } from "@ecom/shared"
import { requireCustomer, setSessionCookie, withStore } from "../auth/middleware"
import { createSession, destroyAllSessions } from "../auth/service"
import { hashPassword, verifyPassword } from "../crypto"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { body, fail } from "../lib/http"
import { limit } from "../lib/rate-limit"

const { customers, orders, orderItems, addresses } = schema
export const account = new Hono<AppEnv>()
account.use("*", withStore, requireCustomer)

const profile = (u: { id: string; email: string; name: string; phone: string | null; emailVerifiedAt: number | null }) => ({ id: u.id, email: u.email, name: u.name, phone: u.phone, emailVerified: u.emailVerifiedAt !== null })

async function me(c: Parameters<typeof requireCustomer>[0]) {
  const [u] = await getDb(c.env.DB).select().from(customers).where(and(eq(customers.id, c.get("customer").id), eq(customers.storeId, c.get("store").id))).limit(1)
  return u!
}

account.get("/profile", async (c) => c.json({ user: profile(await me(c)) }))

account.patch("/profile", body(updateProfileSchema), async (c) => {
  const { name, phone } = c.req.valid("json")
  const db = getDb(c.env.DB)
  await db.update(customers).set({ name, phone: phone || null, updatedAt: Date.now() }).where(eq(customers.id, c.get("customer").id))
  return c.json({ user: profile(await me(c)) })
})

/** Changing the password signs out every OTHER device; this one gets a fresh session. */
account.post("/change-password", body(changePasswordSchema), async (c) => {
  const customer = c.get("customer")
  const limited = await limit(c, `chgpw:${customer.id}`, 8, 15 * 60_000)
  if (limited) return limited
  const { currentPassword, newPassword } = c.req.valid("json")
  const u = await me(c)
  if (!(await verifyPassword(currentPassword, u.passwordHash))) return fail(c, 400, "wrong_password", "Your current password is incorrect")
  const db = getDb(c.env.DB)
  await db.update(customers).set({ passwordHash: await hashPassword(newPassword), updatedAt: Date.now() }).where(eq(customers.id, u.id))
  await destroyAllSessions(db, "customer", u.id)
  setSessionCookie(c, "customer", await createSession(db, c.env.SESSION_SECRET, { type: "customer", id: u.id, storeId: c.get("store").id }))
  return c.json({ ok: true })
})

// ---- orders (unpaid checkouts are not "orders" yet; cancelled ones show only if money was taken) ----
const VISIBLE = sql`(${orders.status} not in ('pending', 'cancelled') or (${orders.status} = 'cancelled' and ${orders.razorpayPaymentId} is not null))`
const own = (c: Parameters<typeof requireCustomer>[0]) => and(eq(orders.storeId, c.get("store").id), eq(orders.customerId, c.get("customer").id), VISIBLE)

account.get("/orders", async (c) => {
  const rows = await getDb(c.env.DB)
    .select({
      id: orders.id, number: orders.number, status: orders.status, totalPaise: orders.totalPaise, createdAt: orders.createdAt,
      itemCount: sql<number>`(select coalesce(sum(quantity), 0) from order_items i where i.order_id = orders.id)`,
      firstTitle: sql<string>`coalesce((select product_title from order_items i where i.order_id = orders.id order by i.id limit 1), '')`,
    })
    .from(orders).where(own(c)).orderBy(desc(orders.createdAt)).limit(100)
  return c.json({ orders: rows satisfies OrderSummaryDto[] })
})

account.get("/orders/:id", async (c) => {
  const db = getDb(c.env.DB)
  const [o] = await db.select().from(orders).where(and(eq(orders.id, c.req.param("id")), own(c))).limit(1)
  if (!o) return fail(c, 404, "not_found", "Order not found")
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(orderItems.id)
  const body: OrderDetailDto = {
    id: o.id, number: o.number, status: o.status, totalPaise: o.totalPaise, createdAt: o.createdAt, itemCount: items.reduce((n, i) => n + i.quantity, 0), firstTitle: items[0]?.productTitle ?? "",
    subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, shippingPaise: o.shippingPaise, taxPaise: o.taxPaise, trackingNumber: o.trackingNumber,
    shippingAddress: o.shippingAddress as OrderDetailDto["shippingAddress"],
    items: items.map((i) => ({ title: i.productTitle, variantTitle: i.variantTitle, quantity: i.quantity, unitPricePaise: i.unitPricePaise, image: i.imageKey })),
  }
  return c.json({ order: body })
})

// ---- saved addresses ----
const addrView = (a: typeof addresses.$inferSelect): SavedAddressDto => ({ id: a.id, label: a.label, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, postalCode: a.postalCode, isDefault: a.isDefault })
const mine = (c: Parameters<typeof requireCustomer>[0]) => and(eq(addresses.storeId, c.get("store").id), eq(addresses.customerId, c.get("customer").id))
const list = async (c: Parameters<typeof requireCustomer>[0]) => (await getDb(c.env.DB).select().from(addresses).where(mine(c)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt))).map(addrView)

account.get("/addresses", async (c) => c.json({ addresses: await list(c) }))

account.post("/addresses", body(savedAddressSchema), async (c) => {
  const db = getDb(c.env.DB)
  const existing = await db.select({ id: addresses.id }).from(addresses).where(mine(c))
  if (existing.length >= MAX_SAVED_ADDRESSES) return fail(c, 409, "limit", `You can save up to ${MAX_SAVED_ADDRESSES} addresses`)
  const { isDefault, ...a } = c.req.valid("json")
  const id = crypto.randomUUID()
  const makeDefault = isDefault || existing.length === 0
  await c.env.DB.batch([
    ...(makeDefault ? [c.env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE store_id = ? AND customer_id = ?").bind(c.get("store").id, c.get("customer").id)] : []),
    c.env.DB.prepare("INSERT INTO addresses (id, store_id, customer_id, label, full_name, phone, line1, line2, city, state, postal_code, country, is_default, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'IN',?,?)")
      .bind(id, c.get("store").id, c.get("customer").id, a.label ?? null, a.fullName, a.phone, a.line1, a.line2 ?? null, a.city, a.state, a.postalCode, makeDefault ? 1 : 0, Date.now()),
  ])
  return c.json({ addresses: await list(c) }, 201)
})

account.put("/addresses/:id", body(savedAddressSchema), async (c) => {
  const { isDefault, ...a } = c.req.valid("json")
  const [row] = await getDb(c.env.DB).select({ id: addresses.id }).from(addresses).where(and(mine(c), eq(addresses.id, c.req.param("id")))).limit(1)
  if (!row) return fail(c, 404, "not_found", "Address not found")
  await c.env.DB.batch([
    ...(isDefault ? [c.env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE store_id = ? AND customer_id = ?").bind(c.get("store").id, c.get("customer").id)] : []),
    c.env.DB.prepare("UPDATE addresses SET label = ?, full_name = ?, phone = ?, line1 = ?, line2 = ?, city = ?, state = ?, postal_code = ?, is_default = CASE WHEN ?9 = 1 THEN 1 ELSE is_default END WHERE id = ?10 AND customer_id = ?11")
      .bind(a.label ?? null, a.fullName, a.phone, a.line1, a.line2 ?? null, a.city, a.state, a.postalCode, isDefault ? 1 : 0, row.id, c.get("customer").id),
  ])
  return c.json({ addresses: await list(c) })
})

account.post("/addresses/:id/default", async (c) => {
  const [row] = await getDb(c.env.DB).select({ id: addresses.id }).from(addresses).where(and(mine(c), eq(addresses.id, c.req.param("id")))).limit(1)
  if (!row) return fail(c, 404, "not_found", "Address not found")
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE addresses SET is_default = 0 WHERE store_id = ? AND customer_id = ?").bind(c.get("store").id, c.get("customer").id),
    c.env.DB.prepare("UPDATE addresses SET is_default = 1 WHERE id = ?").bind(row.id),
  ])
  return c.json({ addresses: await list(c) })
})

account.delete("/addresses/:id", async (c) => {
  const [row] = await getDb(c.env.DB).select().from(addresses).where(and(mine(c), eq(addresses.id, c.req.param("id")))).limit(1)
  if (!row) return fail(c, 404, "not_found", "Address not found")
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM addresses WHERE id = ?").bind(row.id),
    // keep one default: promote the newest remaining address if the default was deleted
    c.env.DB.prepare("UPDATE addresses SET is_default = 1 WHERE id = (SELECT id FROM addresses WHERE store_id = ?1 AND customer_id = ?2 ORDER BY created_at DESC LIMIT 1) AND NOT EXISTS (SELECT 1 FROM addresses WHERE store_id = ?1 AND customer_id = ?2 AND is_default = 1)")
      .bind(c.get("store").id, c.get("customer").id),
  ])
  return c.json({ addresses: await list(c) })
})
