import { and, eq, sql } from "drizzle-orm"
import type { Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import { MAX_LINE_QTY, priceCart, type CartDto, type CartLineDto } from "@ecom/shared"
import { loadCustomer } from "../auth/middleware"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { checkCoupon, findCoupon } from "./coupons"
import { loadFlags } from "./flags"

const { carts, cartItems, productVariants: V, products: P } = schema
const CART_COOKIE = "ecom_cart"
const THIRTY_DAYS = 30 * 24 * 3600

const secure = (c: Context<AppEnv>) => c.env.APP_URL.startsWith("https://")

/**
 * The visitor's cart for THIS store. Signed-in buyers: their account cart. Guests: the cart named by an
 * HttpOnly cookie (a random UUID that is only ever honoured for the store that created it).
 */
export async function resolveCart(c: Context<AppEnv>, create: boolean): Promise<string | null> {
  const db = getDb(c.env.DB)
  const store = c.get("store")
  const customer = await loadCustomer(c)
  if (customer) {
    const [own] = await db.select({ id: carts.id }).from(carts).where(and(eq(carts.storeId, store.id), eq(carts.customerId, customer.id))).limit(1)
    if (own) return own.id
  } else {
    const cookie = getCookie(c, CART_COOKIE)
    if (cookie) {
      const [g] = await db.select({ id: carts.id }).from(carts).where(and(eq(carts.id, cookie), eq(carts.storeId, store.id), sql`${carts.customerId} is null`)).limit(1)
      if (g) return g.id
    }
  }
  if (!create) return null
  const id = crypto.randomUUID()
  await db.insert(carts).values({ id, storeId: store.id, customerId: customer?.id ?? null })
  if (!customer) setCookie(c, CART_COOKIE, id, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: THIRTY_DAYS })
  return id
}

/** On login/register: fold the guest cart (cookie) into the buyer's account cart, then drop the cookie. */
export async function mergeGuestCart(c: Context<AppEnv>, customerId: string) {
  const guestId = getCookie(c, CART_COOKIE)
  if (!guestId) return
  deleteCookie(c, CART_COOKIE, { path: "/", secure: secure(c) })
  const db = getDb(c.env.DB)
  const store = c.get("store")
  const [guest] = await db.select({ id: carts.id }).from(carts).where(and(eq(carts.id, guestId), eq(carts.storeId, store.id), sql`${carts.customerId} is null`)).limit(1)
  if (!guest) return
  const [own] = await db.select({ id: carts.id }).from(carts).where(and(eq(carts.storeId, store.id), eq(carts.customerId, customerId))).limit(1)
  if (!own) {
    await db.update(carts).set({ customerId, updatedAt: Date.now() }).where(eq(carts.id, guest.id))
    return
  }
  // Sum quantities (capped per line); the guest cart is then deleted (its items cascade).
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO cart_items (id, cart_id, variant_id, quantity)
       SELECT lower(hex(randomblob(16))), ?1, variant_id, MIN(quantity, ?3) FROM cart_items WHERE cart_id = ?2
       ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = MIN(cart_items.quantity + excluded.quantity, ?3)`,
    ).bind(own.id, guest.id, MAX_LINE_QTY),
    c.env.DB.prepare("DELETE FROM carts WHERE id = ?").bind(guest.id),
  ])
}

/** Flat shipping always applies; the free-shipping threshold belongs to the `advanced_shipping_tax` feature. */
export async function shippingRules(c: Context<AppEnv>) {
  const store = c.get("store")
  const flags = await loadFlags(c.env.DB, store.id)
  return { flatShippingPaise: store.flatShippingPaise, freeShippingOverPaise: flags.advanced_shipping_tax ? store.freeShippingOverPaise : null }
}

export type CartRow = {
  variantId: string; productId: string; productSlug: string; title: string; variantTitle: string; sku: string; imageKeys: string[]
  price: number; taxBps: number; stock: number; published: boolean; deleted: number | null; quantity: number
}

export async function loadCartRows(c: Context<AppEnv>, cartId: string): Promise<CartRow[]> {
  return getDb(c.env.DB)
    .select({
      variantId: V.id, productId: P.id, productSlug: P.slug, title: P.title, variantTitle: V.title, sku: V.sku, imageKeys: P.imageKeys,
      price: V.pricePaise, taxBps: V.taxBps, stock: V.stock, published: P.isPublished, deleted: P.deletedAt, quantity: cartItems.quantity,
    })
    .from(cartItems)
    .innerJoin(V, eq(V.id, cartItems.variantId))
    .innerJoin(P, eq(P.id, V.productId))
    .where(and(eq(cartItems.cartId, cartId), eq(V.storeId, c.get("store").id)))
    .orderBy(cartItems.id)
}

export const classify = (r: CartRow): CartLineDto["issue"] =>
  !(r.published && r.deleted === null) ? "unavailable" : r.stock <= 0 ? "out_of_stock" : r.quantity > r.stock ? "limited_stock" : null

/** The cart's coupon, evaluated against `subtotalPaise`. Only when the coupons feature is on for this store. */
export async function couponFor(c: Context<AppEnv>, cartId: string, subtotalPaise: number) {
  if (!(await loadFlags(c.env.DB, c.get("store").id)).coupons) return { applied: null, issue: null }
  const row = await c.env.DB.prepare("SELECT coupon_code FROM carts WHERE id = ?").bind(cartId).first<{ coupon_code: string | null }>()
  if (!row?.coupon_code) return { applied: null, issue: null }
  const r = checkCoupon(await findCoupon(c.env.DB, c.get("store").id, row.coupon_code), subtotalPaise)
  return r.ok ? { applied: r, issue: null } : { applied: null, issue: `${row.coupon_code}: ${r.reason}` }
}

/** Builds the cart view from LIVE catalog data; client-supplied prices never exist in this path. */
export async function buildCart(c: Context<AppEnv>, cartId: string | null): Promise<CartDto> {
  const shipping = await shippingRules(c)
  if (!cartId) return { lines: [], totals: priceCart({ lines: [], ...shipping }), itemCount: 0, hasIssues: false, coupon: null, couponIssue: null }
  const rows = await loadCartRows(c, cartId)
  const lines: CartLineDto[] = rows.map((r) => ({
    variantId: r.variantId, productSlug: r.productSlug, title: r.title, variantTitle: r.variantTitle, image: r.imageKeys[0] ?? null,
    unitPricePaise: r.price, quantity: r.quantity, issue: classify(r), maxQuantity: Math.min(MAX_LINE_QTY, Math.max(0, r.stock)),
  }))
  const buyable = rows.filter((r) => classify(r) === null || classify(r) === "limited_stock").map((r) => ({ unitPricePaise: r.price, taxBps: r.taxBps, quantity: Math.min(r.quantity, r.stock) }))
  const { applied, issue } = await couponFor(c, cartId, buyable.reduce((n, l) => n + l.unitPricePaise * l.quantity, 0))
  const totals = priceCart({ lines: buyable, discountPaise: applied?.discountPaise ?? 0, ...shipping })
  return {
    lines, totals, itemCount: lines.reduce((n, l) => n + l.quantity, 0), hasIssues: lines.some((l) => l.issue !== null),
    coupon: applied ? { code: applied.coupon.code, discountPaise: applied.discountPaise } : null, couponIssue: issue,
  }
}

/** The variant must belong to this store, be live, and (without the variants flag) be the default. */
export async function findBuyableVariant(c: Context<AppEnv>, variantId: string, variantsOn: boolean) {
  const store = c.get("store")
  const [v] = await getDb(c.env.DB)
    .select({ id: V.id, stock: V.stock, isDefault: V.isDefault })
    .from(V)
    .innerJoin(P, eq(P.id, V.productId))
    .where(and(eq(V.id, variantId), eq(V.storeId, store.id), eq(P.isPublished, true), sql`${P.deletedAt} is null`))
    .limit(1)
  if (!v || (!variantsOn && !v.isDefault)) return null
  return v
}

