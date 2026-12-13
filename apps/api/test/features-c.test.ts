import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { markPaid } from "../src/lib/orders"
import { ADDRESS, adminFor, buyerWithCart, client, enable, makeProduct, makeStore, mockRazorpay, resetDb, variantOf } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
afterEach(() => vi.restoreAllMocks())

async function paidOrder(slug: string, email: string, productId: string, qty = 1) {
  mockRazorpay()
  const buyer = await buyerWithCart(slug, email, [[await variantOf(productId), qty]])
  const o = await buyer.post("/checkout/orders", { address: ADDRESS })
  const row = await env.DB.prepare("SELECT razorpay_order_id, total_paise FROM orders WHERE id = ?").bind(o.body.orderId).first<{ razorpay_order_id: string; total_paise: number }>()
  await markPaid(env as never, { razorpayOrderId: row!.razorpay_order_id, paymentId: `pay_${email}`, amountPaise: row!.total_paise })
  return o.body.orderId as string
}

describe("all insight routes are flag-gated", () => {
  it("403 when their feature is off", async () => {
    const admin = await adminFor(a)
    const expected: Record<string, string> = { "/admin/dashboard": "Sales dashboard", "/admin/customers": "Customer management", "/admin/audit": "Admin audit log", "/admin/home": "Homepage builder", "/admin/coupons": "Coupons", "/admin/reviews": "Product reviews" }
    for (const [p, label] of Object.entries(expected)) {
      const r = await admin.get(p)
      expect(r.status, p).toBe(403)
      expect(r.body.error.message, p).toContain(label) // the RIGHT feature is named, not some other router's gate
    }
  })
})

describe("sales dashboard", () => {
  it("totals only paid orders of this store, with top products and daily series", async () => {
    await enable(a, "sales_dashboard")
    const admin = await adminFor(a)
    const p1 = await makeProduct(a, "p1", { title: "Lamp", price: 50000, stock: 20 })
    const p2 = await makeProduct(a, "p2", { title: "Mug", price: 20000, stock: 20 })
    await paidOrder("a", "one@example.com", p1, 2)
    await paidOrder("a", "two@example.com", p2, 1)
    // an unpaid checkout and another store's order must not count
    mockRazorpay()
    await (await buyerWithCart("a", "unpaid@example.com", [[await variantOf(p1), 1]])).post("/checkout/orders", { address: ADDRESS })
    await paidOrder("b", "other@example.com", await makeProduct(b, "bp", { price: 99999, stock: 5 }))
    const d = (await admin.get("/admin/dashboard?days=30")).body
    expect(d).toMatchObject({ orders: 2, revenuePaise: 120000, averageOrderPaise: 60000 })
    expect(d.topProducts[0]).toMatchObject({ title: "Lamp", units: 2 })
    expect(d.daily).toHaveLength(1)
    expect(d.byStatus.paid).toBe(2)
  })
})

describe("customer management", () => {
  it("lists this store's customers with order count and spend; search; detail; no cross-store access", async () => {
    await enable(a, "customer_management"); await enable(b, "customer_management")
    const admin = await adminFor(a)
    const p = await makeProduct(a, "p", { price: 10000, stock: 9 })
    await paidOrder("a", "bob@example.com", p, 2)
    await buyerWithCart("a", "idle@example.com", [])
    const list = (await admin.get("/admin/customers")).body.customers
    expect(list).toHaveLength(2)
    expect(list.find((c: { email: string }) => c.email === "bob@example.com")).toMatchObject({ orders: 1, spentPaise: 20000 })
    expect((await admin.get("/admin/customers?q=idle")).body.customers).toHaveLength(1)
    expect((await admin.get("/admin/customers?q=%25")).body.customers).toHaveLength(0)
    const id = list.find((c: { email: string }) => c.email === "bob@example.com").id
    expect((await admin.get(`/admin/customers/${id}`)).body.orders).toHaveLength(1)
    const adminB = await adminFor(b, "b-admin@example.com")
    expect((await adminB.get("/admin/customers")).body.customers).toHaveLength(0)
    expect((await adminB.get(`/admin/customers/${id}`)).status).toBe(404)
  })
})

describe("audit log", () => {
  it("shows this store's entries newest first with the actor; other stores see none of it", async () => {
    await enable(a, "admin_audit_log"); await enable(b, "admin_audit_log")
    const admin = await adminFor(a)
    await admin.post("/admin/categories", { name: "Kitchen", slug: "kitchen", position: 0 })
    const pid = (await admin.post("/admin/products", { title: "Lamp", slug: "lamp", description: "", categoryId: null, imageKeys: [], isFeatured: false, variant: { sku: "L1", pricePaise: 100, compareAtPaise: null, taxBps: 1800 }, stock: 1 })).body.product.id
    await admin.post(`/admin/products/${pid}/publish`)
    const entries = (await admin.get("/admin/audit")).body.entries
    expect(entries.map((e: { action: string }) => e.action)).toEqual(["catalog.publish", "product.create"])
    expect(entries[0].actor).toBe("Test Staff")
    expect(((await (await adminFor(b, "b-admin@example.com")).get("/admin/audit")).body.entries)).toHaveLength(0)
  })
})

describe("homepage builder", () => {
  const cfg = (o: object = {}) => ({ announcement: "Free gift this week", hero: { title: "Big Sale", subtitle: "Up to 50% off", ctaLabel: "Shop now", ctaHref: "/products" }, sections: [{ type: "new", visible: true }, { type: "featured", visible: false }, { type: "categories", visible: true }], ...o })

  it("a draft is invisible until published; publish makes it live; discard drops it", async () => {
    await enable(a, "homepage_builder")
    const admin = await adminFor(a)
    await makeProduct(a, "p")
    expect((await client("a").get("/catalog/home")).body.layout.hero.title).toContain("Everyday essentials") // default
    expect((await admin.put("/admin/home", cfg())).body).toMatchObject({ hasChanges: true })
    expect((await client("a").get("/catalog/home")).body.layout.hero.title).toContain("Everyday essentials")
    expect((await admin.get("/admin/pending")).body.items.some((i: { id: string }) => i.id === "home")).toBe(true)
    await admin.post("/admin/home/publish")
    const layout = (await client("a").get("/catalog/home")).body.layout
    expect(layout).toMatchObject({ announcement: "Free gift this week", hero: { title: "Big Sale" } })
    expect(layout.sections[0].type).toBe("new")
    await admin.put("/admin/home", cfg({ announcement: "later" }))
    expect((await admin.post("/admin/home/discard")).body.hasChanges).toBe(false)
    expect((await admin.post("/admin/home/publish")).status).toBe(409)
  })

  it("Publish-all includes the homepage", async () => {
    await enable(a, "homepage_builder")
    const admin = await adminFor(a)
    await admin.put("/admin/home", cfg())
    const res = (await admin.post("/admin/publish")).body
    expect(res.published).toContain("home")
    expect((await client("a").get("/catalog/home")).body.layout.hero.title).toBe("Big Sale")
  })

  it("rejects unsafe links and bad layouts; store B never sees A's layout; flag off falls back to default", async () => {
    await enable(a, "homepage_builder")
    const admin = await adminFor(a)
    for (const href of ["https://evil.example", "//evil.example", "javascript:alert(1)"]) expect((await admin.put("/admin/home", cfg({ hero: { title: "T!", subtitle: "", ctaLabel: "Go", ctaHref: href } }))).status, href).toBe(400)
    expect((await admin.put("/admin/home", cfg({ sections: [{ type: "new", visible: true }] }))).status).toBe(400)
    await admin.put("/admin/home", cfg()); await admin.post("/admin/home/publish")
    expect((await client("b").get("/catalog/home")).body.layout.hero.title).toContain("Everyday essentials")
    await env.DB.prepare("UPDATE store_feature_flags SET enabled = 0 WHERE store_id = ?").bind(a).run()
    const { clearFlagCache } = await import("../src/lib/flags")
    clearFlagCache()
    expect((await client("a").get("/catalog/home")).body.layout.hero.title).toContain("Everyday essentials")
  })
})
