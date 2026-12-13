import { Hono } from "hono"
import { couponSchema, reviewStatusSchema, type CouponDto } from "@ecom/shared"
import { adminStore, requireStaff } from "../auth/middleware"
import { isUniqueViolation } from "../db"
import type { AppEnv } from "../env"
import { body, fail } from "../lib/http"
import { requireFlag } from "../lib/flags"
import { audit } from "../lib/revalidate"

/** Admin screens for optional features. Each group is gated by its flag, so a store without the feature gets 403 here too. */
export const adminFeatures = new Hono<AppEnv>()
adminFeatures.use("*", requireStaff("admin", "superadmin"), adminStore)

// ---- coupons ----
type Row = { id: string; code: string; type: "percent" | "fixed"; value: number; min_subtotal_paise: number; max_uses: number | null; used_count: number; starts_at: number | null; expires_at: number | null; is_active: number }
const dto = (r: Row): CouponDto => ({ id: r.id, code: r.code, type: r.type, value: r.value, minSubtotalPaise: r.min_subtotal_paise, maxUses: r.max_uses, usedCount: r.used_count, startsAt: r.starts_at, expiresAt: r.expires_at, isActive: r.is_active === 1 })
const list = async (c: Parameters<typeof adminStore>[0]) =>
  (await c.env.DB.prepare("SELECT * FROM coupons WHERE store_id = ? ORDER BY created_at DESC").bind(c.get("store").id).all<Row>()).results.map(dto)

adminFeatures.get("/coupons", requireFlag("coupons"), async (c) => c.json({ coupons: await list(c) }))

adminFeatures.post("/coupons", requireFlag("coupons"), body(couponSchema), async (c) => {
  const d = c.req.valid("json")
  try {
    await c.env.DB.prepare("INSERT INTO coupons (id, store_id, code, type, value, min_subtotal_paise, max_uses, starts_at, expires_at, is_active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), c.get("store").id, d.code, d.type, d.value, d.minSubtotalPaise, d.maxUses, d.startsAt, d.expiresAt, d.isActive ? 1 : 0, Date.now()).run()
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "code_taken", "You already have a coupon with this code")
    throw e
  }
  await audit(c, "coupon.create", "coupon", null, { code: d.code })
  return c.json({ coupons: await list(c) }, 201)
})

adminFeatures.put("/coupons/:id", requireFlag("coupons"), body(couponSchema), async (c) => {
  const d = c.req.valid("json")
  const cur = await c.env.DB.prepare("SELECT used_count FROM coupons WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ used_count: number }>()
  if (!cur) return fail(c, 404, "not_found", "Coupon not found")
  if (d.maxUses !== null && d.maxUses < cur.used_count) return fail(c, 409, "below_used", `It has already been used ${cur.used_count} times`)
  try {
    await c.env.DB.prepare("UPDATE coupons SET code = ?, type = ?, value = ?, min_subtotal_paise = ?, max_uses = ?, starts_at = ?, expires_at = ?, is_active = ? WHERE id = ? AND store_id = ?")
      .bind(d.code, d.type, d.value, d.minSubtotalPaise, d.maxUses, d.startsAt, d.expiresAt, d.isActive ? 1 : 0, c.req.param("id"), c.get("store").id).run()
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "code_taken", "You already have a coupon with this code")
    throw e
  }
  await audit(c, "coupon.update", "coupon", c.req.param("id"), { code: d.code })
  return c.json({ coupons: await list(c) })
})

adminFeatures.delete("/coupons/:id", requireFlag("coupons"), async (c) => {
  const cur = await c.env.DB.prepare("SELECT used_count, code FROM coupons WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ used_count: number; code: string }>()
  if (!cur) return fail(c, 404, "not_found", "Coupon not found")
  if (cur.used_count > 0) return fail(c, 409, "in_use", "This coupon has been used. Deactivate it instead of deleting it.")
  await c.env.DB.prepare("DELETE FROM coupons WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).run()
  await audit(c, "coupon.delete", "coupon", c.req.param("id"), { code: cur.code })
  return c.json({ coupons: await list(c) })
})

// ---- reviews (moderation) ----
adminFeatures.get("/reviews", requireFlag("reviews"), async (c) => {
  const status = c.req.query("status") ?? "pending"
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.rating, r.title, r.body, r.status, r.is_verified_buyer, r.created_at, p.title AS product_title, p.slug AS product_slug, u.name AS author
     FROM reviews r JOIN products p ON p.id = r.product_id JOIN customers u ON u.id = r.customer_id
     WHERE r.store_id = ? AND (?2 = 'all' OR r.status = ?2) ORDER BY r.created_at DESC LIMIT 100`,
  ).bind(c.get("store").id, status).all()
  return c.json({ reviews: results })
})
adminFeatures.post("/reviews/:id/status", requireFlag("reviews"), body(reviewStatusSchema), async (c) => {
  const r = await c.env.DB.prepare("UPDATE reviews SET status = ? WHERE id = ? AND store_id = ?").bind(c.req.valid("json").status, c.req.param("id"), c.get("store").id).run()
  if (r.meta.changes !== 1) return fail(c, 404, "not_found", "Review not found")
  await audit(c, "review.moderate", "review", c.req.param("id"), { status: c.req.valid("json").status })
  return c.json({ ok: true })
})
