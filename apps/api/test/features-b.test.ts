import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ADDRESS, adminFor, buyerWithCart, captureEmails, client, enable, makeProduct, makeStore, mockRazorpay, resetDb, variantOf } from "./helpers"
import { markPaid } from "../src/lib/orders"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
afterEach(() => vi.restoreAllMocks())

const vbody = (o: object = {}) => ({ title: "Large", options: { size: "L" }, sku: "SKU-L", pricePaise: 12000, compareAtPaise: null, taxBps: 1800, lowStockThreshold: 2, stock: 5, ...o })

describe("variants", () => {
  it("admin routes 403 unless product_variants is on", async () => {
    const admin = await adminFor(a)
    const pid = await makeProduct(a, "p")
    expect((await admin.get(`/admin/products/${pid}/variants`)).status).toBe(403)
  })

  it("add, edit, restock and delete variants; the storefront shows them and sells the chosen one", async () => {
    await enable(a, "product_variants")
    const admin = await adminFor(a)
    const pid = await makeProduct(a, "shirt", { price: 10000, stock: 5 })
    const created = await admin.post(`/admin/products/${pid}/variants`, vbody())
    expect(created.status).toBe(201)
    expect(created.body.variants.map((v: { title: string }) => v.title)).toEqual(["Default", "Large"])
    expect((await admin.post(`/admin/products/${pid}/variants`, vbody())).body.error.code).toBe("sku_taken")

    const shown = (await client("a").get("/catalog/products/shirt")).body.product.variants
    expect(shown.map((v: { title: string }) => v.title)).toEqual(["Default", "Large"])

    const large = created.body.variants[1].id
    const buyer = await buyerWithCart("a", "b@example.com", [[large, 2]])
    expect((await buyer.get("/cart")).body.totals.subtotalPaise).toBe(24000)

    expect((await admin.put(`/admin/variants/${large}`, { ...vbody(), pricePaise: 13000 })).body.variants[1].pricePaise).toBe(13000)
    expect((await admin.post(`/admin/variants/${large}/stock`, { delta: -5 })).body.variants[1].stock).toBe(0)
    expect((await admin.post(`/admin/variants/${large}/stock`, { delta: -1 })).status).toBe(409)
    expect((await admin.delete(`/admin/variants/${large}`)).body.variants).toHaveLength(1)
    expect((await buyer.get("/cart")).body.lines).toHaveLength(0)
  })

  it("the main variant can't be edited here or removed; refuses deleting one in an open checkout", async () => {
    await enable(a, "product_variants")
    mockRazorpay()
    const admin = await adminFor(a)
    const pid = await makeProduct(a, "p", { stock: 5 })
    const main = await variantOf(pid)
    expect((await admin.put(`/admin/variants/${main}`, vbody())).body.error.code).toBe("default_variant")
    expect((await admin.delete(`/admin/variants/${main}`)).status).toBe(400)
    const v2 = (await admin.post(`/admin/products/${pid}/variants`, vbody())).body.variants[1].id
    const buyer = await buyerWithCart("a", "b@example.com", [[v2, 1]])
    await buyer.post("/checkout/orders", { address: ADDRESS })
    expect((await admin.delete(`/admin/variants/${v2}`)).body.error.code).toBe("in_checkout")
  })

  it("is isolated per store", async () => {
    await enable(a, "product_variants"); await enable(b, "product_variants")
    const adminB = await adminFor(b, "b@example.com")
    const pid = await makeProduct(a, "p")
    expect((await adminB.get(`/admin/products/${pid}/variants`)).status).toBe(404)
    expect((await adminB.post(`/admin/products/${pid}/variants`, vbody())).status).toBe(404)
    expect((await adminB.delete(`/admin/variants/${await variantOf(pid)}`)).status).toBe(404)
  })
})

async function pay(slug: string, email: string, variant: string, qty: number) {
  mockRazorpay()
  const buyer = await buyerWithCart(slug, email, [[variant, qty]])
  const o = await buyer.post("/checkout/orders", { address: ADDRESS })
  if (o.status !== 201) throw new Error(`checkout ${o.status}: ${JSON.stringify(o.body)}`)
  const row = await env.DB.prepare("SELECT razorpay_order_id, total_paise FROM orders WHERE id = ?").bind(o.body.orderId).first<{ razorpay_order_id: string; total_paise: number }>()
  await markPaid(env as never, { razorpayOrderId: row!.razorpay_order_id, paymentId: `pay_${email}`, amountPaise: row!.total_paise })
  return o.body.orderId as string
}

describe("low-stock alerts", () => {
  it("email the store admins once, when an order pushes stock across the threshold", async () => {
    await enable(a, "low_stock_alerts")
    await adminFor(a, "owner@example.com")
    const pid = await makeProduct(a, "p", { stock: 10 })
    await env.DB.prepare("UPDATE product_variants SET low_stock_threshold = 3 WHERE product_id = ?").bind(pid).run()
    const v = await variantOf(pid)
    const mail = captureEmails()
    const count = () => mail.count()
    const before = count()
    await pay("a", "one@example.com", v, 2) // 10 -> 8: above threshold, no alert
    const afterFirst = count()
    await pay("a", "two@example.com", v, 6) // 8 -> 2: crosses 3
    const lowMails = mail.lines().filter((l) => l.includes("Low stock"))
    expect(lowMails).toHaveLength(1)
    expect(lowMails[0]).toContain("owner@example.com")
    await pay("a", "three@example.com", v, 1) // 2 -> 1: already below, no second alert
    expect(mail.lines().filter((l) => l.includes("Low stock"))).toHaveLength(1)
    expect(afterFirst - before).toBeGreaterThanOrEqual(1) // normal order emails still go out
    mail.restore()
  })

  it("send nothing when the feature is off", async () => {
    await adminFor(a, "owner@example.com")
    const pid = await makeProduct(a, "p", { stock: 4 })
    const mail = captureEmails()
    await pay("a", "one@example.com", await variantOf(pid), 4)
    expect(mail.lines().some((l) => l.includes("Low stock"))).toBe(false)
    mail.restore()
  })
})

describe("order status emails", () => {
  async function shippedFlow(on: boolean) {
    if (on) await enable(a, "order_status_emails")
    const admin = await adminFor(a)
    const pid = await makeProduct(a, "p", { stock: 5 })
    const id = await pay("a", "cust@example.com", await variantOf(pid), 1)
    const mail = captureEmails()
    await admin.post(`/admin/orders/${id}/status`, { status: "processing" })
    await admin.post(`/admin/orders/${id}/status`, { status: "shipped", trackingNumber: "TRK-77" })
    await admin.post(`/admin/orders/${id}/status`, { status: "delivered" })
    const lines = mail.lines()
    mail.restore()
    return lines
  }
  it("customer gets shipped (with tracking) and delivered emails when the feature is on", async () => {
    const lines = await shippedFlow(true)
    expect(lines.some((l) => l.includes("has shipped") && l.includes("cust@example.com"))).toBe(true)
    expect(lines.some((l) => l.includes("was delivered"))).toBe(true)
  })
  it("sends nothing when the feature is off", async () => {
    const lines = await shippedFlow(false)
    expect(lines.some((l) => l.includes("has shipped") || l.includes("was delivered"))).toBe(false)
  })
})
