import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { expireStaleOrders } from "../src/lib/orders"
import { ADDRESS, adminFor, buyerWithCart, client, coupon, enable, makeProduct, makeStore, mockRazorpay, registerBuyer, resetDb, variantOf } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
afterEach(() => vi.restoreAllMocks())

const stock = async (v: string) => (await env.DB.prepare("SELECT stock FROM product_variants WHERE id = ?").bind(v).first<{ stock: number }>())!.stock
const used = async (code = "SAVE10") => (await env.DB.prepare("SELECT used_count FROM coupons WHERE code = ?").bind(code).first<{ used_count: number }>())!.used_count

describe("coupons", () => {
  it("are completely off unless the flag is on: cart and admin routes return 403", async () => {
    const buyer = await buyerWithCart("a", "x@example.com", [])
    expect((await buyer.post("/cart/coupon", { code: "SAVE10" })).status).toBe(403)
    const admin = await adminFor(a)
    expect((await admin.get("/admin/coupons")).status).toBe(403)
    expect((await admin.post("/admin/coupons", coupon())).status).toBe(403)
  })

  it("admin creates, validates, edits and deletes coupons", async () => {
    await enable(a, "coupons")
    const admin = await adminFor(a)
    expect((await admin.post("/admin/coupons", coupon())).status).toBe(201)
    expect((await admin.post("/admin/coupons", coupon())).body.error.code).toBe("code_taken")
    expect((await admin.post("/admin/coupons", coupon({ code: "BIG", value: 95 }))).status).toBe(400)
    expect((await admin.post("/admin/coupons", coupon({ code: "BAD", startsAt: 10, expiresAt: 5 }))).status).toBe(400)
    const id = (await admin.get("/admin/coupons")).body.coupons[0].id
    expect((await admin.put(`/admin/coupons/${id}`, coupon({ value: 15 }))).body.coupons[0].value).toBe(15)
    expect((await admin.delete(`/admin/coupons/${id}`)).body.coupons).toHaveLength(0)
  })

  it("applies a percent and a fixed discount to the cart total (and tax), and can be removed", async () => {
    await enable(a, "coupons")
    const admin = await adminFor(a)
    await admin.post("/admin/coupons", coupon({ minSubtotalPaise: 0 }))
    await admin.post("/admin/coupons", coupon({ code: "FLAT50", type: "fixed", value: 5000 }))
    const p = await makeProduct(a, "p", { price: 100000, stock: 9 })
    const buyer = await buyerWithCart("a", "b@example.com", [[await variantOf(p), 1]])
    const r = await buyer.post("/cart/coupon", { code: " save10 " })
    expect(r.body.coupon).toEqual({ code: "SAVE10", discountPaise: 10000 })
    expect(r.body.totals).toMatchObject({ discountPaise: 10000, totalPaise: 90000, taxPaise: Math.round((90000 * 1800) / 11800) })
    expect((await buyer.post("/cart/coupon", { code: "FLAT50" })).body.totals.totalPaise).toBe(95000)
    expect((await buyer.delete("/cart/coupon")).body.coupon).toBeNull()
  })

  it("rejects unknown, inactive, expired, not-yet-active, below-minimum and other-store codes", async () => {
    await enable(a, "coupons")
    const admin = await adminFor(a)
    for (const c of [coupon({ code: "OFF", isActive: false }), coupon({ code: "OLD", expiresAt: Date.now() - 1000 }), coupon({ code: "SOON", startsAt: Date.now() + 86400000 }), coupon({ code: "MIN", minSubtotalPaise: 500000 })]) await admin.post("/admin/coupons", c)
    await env.DB.prepare("INSERT INTO coupons (id, store_id, code, type, value, min_subtotal_paise, is_active, created_at) VALUES ('other-coupon-id', ?, 'THEIRS', 'percent', 50, 0, 1, ?)").bind(b, Date.now()).run()
    const p = await makeProduct(a, "p", { price: 10000, stock: 9 })
    const buyer = await buyerWithCart("a", "b@example.com", [[await variantOf(p), 1]])
    for (const code of ["NOPE", "OFF", "OLD", "SOON", "MIN", "THEIRS"]) {
      const r = await buyer.post("/cart/coupon", { code })
      expect(r.status, code).toBe(400)
      expect(r.body.error.code).toBe("coupon_invalid")
    }
    expect((await buyer.get("/cart")).body.coupon).toBeNull()
  })

  it("checkout applies the discount, records the code and counts the use; expiry gives the use back", async () => {
    await enable(a, "coupons")
    mockRazorpay()
    const admin = await adminFor(a)
    await admin.post("/admin/coupons", coupon({ maxUses: 5 }))
    const p = await makeProduct(a, "p", { price: 100000, stock: 9 })
    const buyer = await buyerWithCart("a", "b@example.com", [[await variantOf(p), 1]])
    await buyer.post("/cart/coupon", { code: "SAVE10" })
    const res = await buyer.post("/checkout/orders", { address: ADDRESS })
    expect(res.status).toBe(201)
    expect(res.body.amountPaise).toBe(90000)
    expect(await env.DB.prepare("SELECT coupon_code, discount_paise FROM orders WHERE id = ?").bind(res.body.orderId).first()).toMatchObject({ coupon_code: "SAVE10", discount_paise: 10000 })
    expect(await used()).toBe(1)
    await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ?").bind(Date.now() - 1, res.body.orderId).run()
    await expireStaleOrders(env.DB)
    await expireStaleOrders(env.DB)
    expect(await used()).toBe(0) // released once, never negative
  })

  it("a coupon with one use left goes to exactly one of two racing buyers; the loser keeps their stock", async () => {
    await enable(a, "coupons")
    mockRazorpay()
    const admin = await adminFor(a)
    await admin.post("/admin/coupons", coupon({ maxUses: 1 }))
    const p = await makeProduct(a, "p", { price: 50000, stock: 10 })
    const v = await variantOf(p)
    const [c1, c2] = [await buyerWithCart("a", "one@example.com", [[v, 1]]), await buyerWithCart("a", "two@example.com", [[v, 1]])]
    await c1.post("/cart/coupon", { code: "SAVE10" })
    await c2.post("/cart/coupon", { code: "SAVE10" })
    const [r1, r2] = await Promise.all([c1.post("/checkout/orders", { address: ADDRESS }), c2.post("/checkout/orders", { address: ADDRESS })])
    expect([r1.status, r2.status].sort()).toEqual([201, 409])
    expect(await used()).toBe(1)
    expect(await stock(v)).toBe(9) // the aborted batch took no stock
  })

  it("a code that stopped being valid after it was applied blocks checkout with the reason", async () => {
    await enable(a, "coupons")
    mockRazorpay()
    const admin = await adminFor(a)
    await admin.post("/admin/coupons", coupon())
    const p = await makeProduct(a, "p", { price: 50000, stock: 10 })
    const buyer = await buyerWithCart("a", "b@example.com", [[await variantOf(p), 1]])
    await buyer.post("/cart/coupon", { code: "SAVE10" })
    await env.DB.prepare("UPDATE coupons SET is_active = 0").run()
    expect((await buyer.get("/cart")).body).toMatchObject({ coupon: null, couponIssue: expect.stringContaining("SAVE10") })
    const res = await buyer.post("/checkout/orders", { address: ADDRESS })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe("coupon_invalid")
  })

  it("turning the feature off removes the discount from carts and checkout", async () => {
    await enable(a, "coupons")
    const admin = await adminFor(a)
    await admin.post("/admin/coupons", coupon())
    const p = await makeProduct(a, "p", { price: 100000, stock: 9 })
    const buyer = await buyerWithCart("a", "b@example.com", [[await variantOf(p), 1]])
    await buyer.post("/cart/coupon", { code: "SAVE10" })
    await env.DB.prepare("UPDATE store_feature_flags SET enabled = 0").run()
    const { clearFlagCache } = await import("../src/lib/flags")
    clearFlagCache()
    expect((await buyer.get("/cart")).body).toMatchObject({ coupon: null, couponIssue: null })
  })
})

async function paidBuyer(slug: string, email: string, productId: string) {
  mockRazorpay()
  const buyer = await buyerWithCart(slug, email, [[await variantOf(productId), 1]])
  const o = await buyer.post("/checkout/orders", { address: ADDRESS })
  await env.DB.prepare("UPDATE orders SET status = 'paid', razorpay_payment_id = ? WHERE id = ?").bind(`pay_${email}`, o.body.orderId).run()
  return buyer
}

describe("reviews", () => {
  it("are off unless the flag is on", async () => {
    const p = await makeProduct(a, "p")
    expect((await client("a").get("/reviews/product/p")).status).toBe(403)
    const buyer = await buyerWithCart("a", "x@example.com", [])
    expect((await buyer.post("/reviews", { productSlug: "p", rating: 5 })).status).toBe(403)
    expect(p).toBeTruthy()
  })

  it("only buyers of the product can review; reviews wait for approval; one per buyer", async () => {
    await enable(a, "reviews")
    await makeProduct(a, "p", { title: "Lamp" })
    const pid = (await env.DB.prepare("SELECT id FROM products WHERE slug = 'p'").first<{ id: string }>())!.id
    const stranger = await buyerWithCart("a", "stranger@example.com", [])
    expect((await stranger.post("/reviews", { productSlug: "p", rating: 5 })).body.error.code).toBe("not_a_buyer")
    expect((await stranger.get("/reviews/mine/p")).body).toMatchObject({ canReview: false, hasBought: false })

    const buyer = await paidBuyer("a", "bob.builder@example.com", pid)
    expect((await buyer.get("/reviews/mine/p")).body.canReview).toBe(true)
    expect((await buyer.post("/reviews", { productSlug: "p", rating: 4, title: "Good", body: "Works well" })).status).toBe(201)
    expect((await buyer.post("/reviews", { productSlug: "p", rating: 1 })).body.error.code).toBe("already_reviewed")
    expect((await buyer.post("/reviews", { productSlug: "p", rating: 9 })).status).toBe(400)
    expect((await client("a").get("/reviews/product/p")).body.reviews).toHaveLength(0) // pending

    const admin = await adminFor(a)
    const pending = (await admin.get("/admin/reviews")).body.reviews
    expect(pending).toHaveLength(1)
    await admin.post(`/admin/reviews/${pending[0].id}/status`, { status: "approved" })
    const pub = (await client("a").get("/reviews/product/p")).body
    expect(pub.summary).toMatchObject({ average: 4, count: 1 })
    expect(pub.reviews[0]).toMatchObject({ rating: 4, isVerifiedBuyer: true, author: "bob.builder@example.com".split("@")[0] === "x" ? "" : expect.any(String) })
    expect(JSON.stringify(pub)).not.toContain("example.com") // no email addresses leak
    await admin.post(`/admin/reviews/${pending[0].id}/status`, { status: "rejected" })
    expect((await client("a").get("/reviews/product/p")).body.reviews).toHaveLength(0)
  })

  it("admin B cannot moderate store A's reviews", async () => {
    await enable(a, "reviews"); await enable(b, "reviews")
    const pid = await makeProduct(a, "p")
    const buyer = await paidBuyer("a", "r@example.com", pid)
    await buyer.post("/reviews", { productSlug: "p", rating: 5 })
    const id = (await env.DB.prepare("SELECT id FROM reviews").first<{ id: string }>())!.id
    const adminB = await adminFor(b, "b-admin@example.com")
    expect((await adminB.post(`/admin/reviews/${id}/status`, { status: "approved" })).status).toBe(404)
    expect((await adminB.get("/admin/reviews?status=all")).body.reviews).toHaveLength(0)
  })
})

describe("wishlist", () => {
  it("is off unless the flag is on", async () => {
    await makeProduct(a, "p")
    const buyer = await buyerWithCart("a", "w@example.com", [])
    expect((await buyer.get("/wishlist")).status).toBe(403)
  })

  it("saves, lists and removes live products; stays private to the buyer", async () => {
    await enable(a, "wishlist")
    await makeProduct(a, "lamp", { title: "Lamp", price: 12345 })
    await makeProduct(a, "hidden", { published: false })
    const me = await buyerWithCart("a", "me@example.com", [])
    expect((await me.put("/wishlist/lamp")).body.saved).toBe(true)
    expect((await me.put("/wishlist/lamp")).status).toBe(200) // idempotent
    expect((await me.put("/wishlist/hidden")).status).toBe(404)
    expect((await me.get("/wishlist")).body.items).toEqual([expect.objectContaining({ slug: "lamp", pricePaise: 12345, inStock: true })])
    expect((await me.get("/wishlist/has/lamp")).body.saved).toBe(true)
    const other = await buyerWithCart("a", "other@example.com", [])
    expect((await other.get("/wishlist")).body.items).toHaveLength(0)
    expect((await client("a").get("/wishlist")).status).toBe(401)
    expect((await me.delete("/wishlist/lamp")).body.saved).toBe(false)
    expect((await me.get("/wishlist")).body.items).toHaveLength(0)
  })

  it("drops products that were unpublished or deleted since they were saved", async () => {
    await enable(a, "wishlist")
    const pid = await makeProduct(a, "gone")
    const me = await buyerWithCart("a", "me@example.com", [])
    await me.put("/wishlist/gone")
    await env.DB.prepare("UPDATE products SET is_published = 0 WHERE id = ?").bind(pid).run()
    expect((await me.get("/wishlist")).body.items).toHaveLength(0)
  })
})
