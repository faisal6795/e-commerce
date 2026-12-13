import { and, eq, sql } from "drizzle-orm"
import { Hono } from "hono"
import { MAX_CART_LINES, MAX_LINE_QTY, addToCartSchema, applyCouponSchema, setQtySchema } from "@ecom/shared"
import { withStore } from "../auth/middleware"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { buildCart, findBuyableVariant, loadCartRows, classify, resolveCart } from "../lib/cart"
import { checkCoupon, findCoupon, normalizeCode } from "../lib/coupons"
import { loadFlags, requireFlag } from "../lib/flags"
import { body, clientIp, fail } from "../lib/http"
import { limit } from "../lib/rate-limit"

const { cartItems } = schema
export const cart = new Hono<AppEnv>()
cart.use("*", withStore)

cart.get("/", async (c) => c.json(await buildCart(c, await resolveCart(c, false))))

cart.post("/items", body(addToCartSchema), async (c) => {
  const { variantId, quantity } = c.req.valid("json")
  const variantsOn = (await loadFlags(c.env.DB, c.get("store").id)).product_variants
  const v = await findBuyableVariant(c, variantId, variantsOn)
  if (!v) return fail(c, 404, "not_found", "This product is not available")
  if (v.stock <= 0) return fail(c, 409, "out_of_stock", "This item is out of stock")

  const limited = await limit(c, `cartadd:${clientIp(c)}`, 200, 3600_000) // stops cart-spam from one address
  if (limited) return limited
  const cartId = (await resolveCart(c, true))!
  const db = getDb(c.env.DB)
  const [existing] = await db.select({ quantity: cartItems.quantity }).from(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId))).limit(1)
  if (!existing) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(cartItems).where(eq(cartItems.cartId, cartId))
    if (n >= MAX_CART_LINES) return fail(c, 409, "cart_full", `A cart can hold up to ${MAX_CART_LINES} different items`)
  }
  const next = Math.min((existing?.quantity ?? 0) + quantity, MAX_LINE_QTY, v.stock)
  await db
    .insert(cartItems)
    .values({ cartId, variantId, quantity: next })
    .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.variantId], set: { quantity: next } })
  return c.json(await buildCart(c, cartId))
})

cart.patch("/items/:variantId", body(setQtySchema), async (c) => {
  const cartId = await resolveCart(c, false)
  if (!cartId) return fail(c, 404, "not_found", "Your cart is empty")
  const variantId = c.req.param("variantId")
  const { quantity } = c.req.valid("json")
  const db = getDb(c.env.DB)
  if (quantity === 0) {
    await db.delete(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)))
    return c.json(await buildCart(c, cartId))
  }
  const variantsOn = (await loadFlags(c.env.DB, c.get("store").id)).product_variants
  const v = await findBuyableVariant(c, variantId, variantsOn)
  if (!v || v.stock <= 0) return fail(c, 409, "out_of_stock", "This item is no longer available")
  await db.update(cartItems).set({ quantity: Math.min(quantity, v.stock, MAX_LINE_QTY) }).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)))
  return c.json(await buildCart(c, cartId))
})

cart.delete("/items/:variantId", async (c) => {
  const cartId = await resolveCart(c, false)
  if (cartId) await getDb(c.env.DB).delete(cartItems).where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, c.req.param("variantId"))))
  return c.json(await buildCart(c, cartId))
})

// ---- coupons (feature-flagged: 403 when `coupons` is off for the store) ----
cart.post("/coupon", requireFlag("coupons"), body(applyCouponSchema), async (c) => {
  const limited = await limit(c, `coupon:${clientIp(c)}`, 30, 10 * 60_000) // stops guessing codes
  if (limited) return limited
  const cartId = await resolveCart(c, false)
  if (!cartId) return fail(c, 400, "coupon_invalid", "Add something to your cart first")
  const rows = (await loadCartRows(c, cartId)).filter((r) => classify(r) === null)
  const subtotal = rows.reduce((n, r) => n + r.price * Math.min(r.quantity, r.stock), 0)
  const code = normalizeCode(c.req.valid("json").code)
  const check = checkCoupon(await findCoupon(c.env.DB, c.get("store").id, code), subtotal)
  if (!check.ok) return fail(c, 400, "coupon_invalid", check.reason)
  await c.env.DB.prepare("UPDATE carts SET coupon_code = ?, updated_at = ? WHERE id = ?").bind(check.coupon.code, Date.now(), cartId).run()
  return c.json(await buildCart(c, cartId))
})

cart.delete("/coupon", async (c) => {
  const cartId = await resolveCart(c, false)
  if (cartId) await c.env.DB.prepare("UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?").bind(Date.now(), cartId).run()
  return c.json(await buildCart(c, cartId))
})
