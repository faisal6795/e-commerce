import { SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ADDRESS, adminFor, buyerWithCart, makeProduct, makeStore, mockRazorpay, resetDb, variantOf, client } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
afterEach(() => vi.restoreAllMocks())

const cookie = (c: ReturnType<typeof client>) => [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ")
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])
async function upload(c: ReturnType<typeof client>, bytes: Uint8Array | string, name = "x.png", type = "image/png") {
  const fd = new FormData()
  fd.append("file", new File([bytes], name, { type }))
  const res = await SELF.fetch("http://api.test/admin/uploads", { method: "POST", body: fd, headers: { cookie: cookie(c) } })
  return { status: res.status, body: (await res.json()) as { key?: string; error?: { code: string } } }
}

describe("uploads", () => {
  it("stores a real image under the admin's own store and serves it with the detected type", async () => {
    const admin = await adminFor(a)
    const r = await upload(admin, PNG, "photo.png")
    expect(r.status).toBe(201)
    expect(r.body.key).toMatch(new RegExp(`^${a}/[0-9a-f-]{36}\\.png$`))
    const got = await SELF.fetch(`http://api.test/media/${r.body.key}`)
    expect(got.status).toBe(200)
    expect(got.headers.get("content-type")).toBe("image/png")
    // two uploads never share a key
    expect((await upload(admin, PNG)).body.key).not.toBe(r.body.key)
  })

  it("rejects SVG, HTML and other files by content, whatever the name or declared type claims", async () => {
    const admin = await adminFor(a)
    expect((await upload(admin, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "a.png", "image/png")).body.error?.code).toBe("unsupported_type")
    expect((await upload(admin, "<html><script>1</script></html>", "a.jpg", "image/jpeg")).status).toBe(400)
    expect((await upload(admin, "MZ\x90\x00 not an image", "a.webp", "image/webp")).status).toBe(400)
  })

  it("caps the size and needs a signed-in admin", async () => {
    const admin = await adminFor(a)
    const big = new Uint8Array(5 * 1024 * 1024 + 10)
    big.set(PNG)
    expect((await upload(admin, big)).body.error?.code).toBe("too_large")
    expect((await upload(client(), PNG)).status).toBe(401)
  })
})

describe("order management", () => {
  async function paid() {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 10, price: 50000 })
    const v = await variantOf(p)
    const buyer = await buyerWithCart("a", "buy@example.com", [[v, 2]])
    const { body } = await buyer.post("/checkout/orders", { address: ADDRESS })
    await env.DB.prepare("UPDATE orders SET status = 'paid', razorpay_payment_id = 'pay_1', paid_at = ? WHERE id = ?").bind(Date.now(), body.orderId).run()
    return { id: body.orderId as string, v }
  }
  const stock = async (v: string) => (await env.DB.prepare("SELECT stock FROM product_variants WHERE id = ?").bind(v).first<{ stock: number }>())!.stock

  it("lists paid orders and hides unpaid checkouts; detail shows items and address", async () => {
    const admin = await adminFor(a)
    const { id } = await paid()
    const list = (await admin.get("/admin/orders")).body.orders
    expect(list).toEqual([expect.objectContaining({ id, status: "paid", customerName: "Bob Buyer", itemCount: 2 })])
    expect((await admin.get(`/admin/orders/${id}`)).body.order).toMatchObject({ paymentId: "pay_1", items: [expect.objectContaining({ quantity: 2 })], shippingAddress: { city: "Pune" } })
    expect((await admin.get("/admin/orders?filter=toship")).body.orders).toHaveLength(1)
    expect((await admin.get("/admin/orders?q=buy@")).body.orders).toHaveLength(1)
    expect((await admin.get("/admin/orders?q=nobody")).body.orders).toHaveLength(0)
  })

  it("follows paid -> processing -> shipped (tracking required) -> delivered and refuses skips", async () => {
    const admin = await adminFor(a)
    const { id } = await paid()
    const go = (status: string, trackingNumber?: string) => admin.post(`/admin/orders/${id}/status`, { status, trackingNumber })
    expect((await go("delivered")).status).toBe(409) // can't skip
    expect((await go("processing")).status).toBe(200)
    expect((await go("shipped")).body.error.code).toBe("tracking_required")
    expect((await go("shipped", "TRK-9")).status).toBe(200)
    expect((await go("processing")).status).toBe(409) // no going back
    expect((await go("delivered")).status).toBe(200)
    expect((await admin.get(`/admin/orders/${id}`)).body.order).toMatchObject({ status: "delivered", trackingNumber: "TRK-9" })
  })

  it("cancelling a paid order restores stock exactly once; a repeat cancel is refused", async () => {
    const admin = await adminFor(a)
    const { id, v } = await paid()
    expect(await stock(v)).toBe(8)
    expect((await admin.post(`/admin/orders/${id}/status`, { status: "cancelled" })).status).toBe(200)
    expect(await stock(v)).toBe(10)
    expect((await admin.post(`/admin/orders/${id}/status`, { status: "cancelled" })).status).toBe(409)
    expect(await stock(v)).toBe(10)
  })

  it("cancelled-with-payment orders appear under 'refund needed' and can be marked refunded", async () => {
    const admin = await adminFor(a)
    const { id } = await paid()
    await admin.post(`/admin/orders/${id}/status`, { status: "cancelled" })
    expect((await admin.get("/admin/orders?filter=refund")).body.orders).toHaveLength(1)
    expect((await admin.get(`/admin/orders/${id}`)).body.order.needsRefund).toBe(true)
    expect((await admin.get("/admin/summary")).body.refundsNeeded).toBe(1)
    expect((await admin.post(`/admin/orders/${id}/status`, { status: "refunded" })).status).toBe(200)
    expect((await admin.get("/admin/orders?filter=refund")).body.orders).toHaveLength(0)
  })

  it("admin A cannot see or change store B's orders", async () => {
    const adminB = await adminFor(b, "b-admin@example.com")
    const { id } = await paid()
    expect((await adminB.get("/admin/orders")).body.orders).toHaveLength(0)
    expect((await adminB.get(`/admin/orders/${id}`)).status).toBe(404)
    expect((await adminB.post(`/admin/orders/${id}/status`, { status: "processing" })).status).toBe(404)
    expect((await env.DB.prepare("SELECT status FROM orders WHERE id = ?").bind(id).first<{ status: string }>())!.status).toBe("paid")
  })
})

describe("settings and summary", () => {
  it("saves store settings immediately; the free-shipping threshold is ignored without the feature", async () => {
    const admin = await adminFor(a)
    const body = { name: "Renamed", supportEmail: "help@example.com", gstin: "27AAPFU0939F1ZV", flatShippingPaise: 5900, freeShippingOverPaise: 99900, defaultTaxBps: 1200 }
    const res = await admin.put("/admin/settings", body)
    expect(res.status).toBe(200)
    expect(res.body.settings).toMatchObject({ name: "Renamed", flatShippingPaise: 5900, defaultTaxBps: 1200, freeShippingOverPaise: null })
    expect(res.body.canEditFreeShipping).toBe(false)
    await env.DB.prepare("INSERT INTO store_feature_flags (store_id, key, enabled, updated_at) VALUES (?, 'advanced_shipping_tax', 1, ?)").bind(a, Date.now()).run()
    const { clearFlagCache } = await import("../src/lib/flags")
    clearFlagCache()
    expect((await admin.put("/admin/settings", body)).body.settings.freeShippingOverPaise).toBe(99900)
  })

  it("validates settings", async () => {
    const admin = await adminFor(a)
    const ok = { name: "Shop", supportEmail: "", gstin: "", flatShippingPaise: 0, freeShippingOverPaise: null, defaultTaxBps: 1800 }
    expect((await admin.put("/admin/settings", { ...ok, gstin: "bad" })).status).toBe(400)
    expect((await admin.put("/admin/settings", { ...ok, flatShippingPaise: -1 })).status).toBe(400)
    expect((await admin.put("/admin/settings", { ...ok, supportEmail: "nope" })).status).toBe(400)
    expect((await admin.put("/admin/settings", ok)).status).toBe(200)
  })

  it("summary counts work waiting: unpublished items, out of stock, orders to ship", async () => {
    const admin = await adminFor(a)
    await admin.post("/admin/products", { title: "New", slug: "new-one", description: "", categoryId: null, imageKeys: [], isFeatured: false, variant: { sku: "N1", pricePaise: 100, compareAtPaise: null, taxBps: 1800 }, stock: 0 })
    const s = (await admin.get("/admin/summary")).body
    expect(s).toMatchObject({ pendingPublish: 1, toShip: 0, refundsNeeded: 0 })
  })
})
