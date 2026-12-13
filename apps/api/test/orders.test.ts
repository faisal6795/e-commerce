import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { expireStaleOrders } from "../src/lib/orders"
import { ADDRESS, buyerWithCart, captureEmails, client, hmac, makeProduct, makeStore, mockRazorpay, resetDb, variantOf } from "./helpers"

let a: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
})
afterEach(() => { vi.restoreAllMocks() })

const stockOf = async (variantId: string) => (await env.DB.prepare("SELECT stock FROM product_variants WHERE id = ?").bind(variantId).first<{ stock: number }>())!.stock
const order = async (id: string) => (await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<Record<string, unknown>>())!
const pay = (c: ReturnType<typeof client>) => c.post("/checkout/orders", { address: ADDRESS })
const webhook = async (event: string, payment: object, eventId = crypto.randomUUID(), secret = "fake-webhook-secret") => {
  const raw = JSON.stringify({ event, payload: { payment: { entity: payment } } })
  const { SELF } = await import("cloudflare:test")
  return SELF.fetch("http://api.test/webhooks/razorpay", { method: "POST", body: raw, headers: { "x-razorpay-signature": await hmac(secret, raw), "x-razorpay-event-id": eventId } })
}
const captured = (o: { razorpay_order_id: string; total_paise: number }, id = "pay_ok1") => ({ id, order_id: o.razorpay_order_id, amount: o.total_paise, status: "captured" })

describe("creating an order", () => {
  it("snapshots prices, reserves stock, numbers the order and opens a Razorpay order", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { title: "Lamp", price: 100000, stock: 5 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "b@example.com", [[v, 2]])
    const res = await pay(c)
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ number: 1001, amountPaise: 200000 + 0, currency: "INR", keyId: "rzp_test_fake", razorpayOrderId: "order_test1" })
    expect(await stockOf(v)).toBe(3)
    const o = await order(res.body.orderId)
    expect(o).toMatchObject({ status: "pending", subtotal_paise: 200000, total_paise: 200000, tax_paise: Math.round((200000 * 1800) / 11800) })
    const item = await env.DB.prepare("SELECT product_title, unit_price_paise, quantity FROM order_items WHERE order_id = ?").bind(res.body.orderId).first()
    expect(item).toMatchObject({ product_title: "Lamp", unit_price_paise: 100000, quantity: 2 })
    // later price edits never change the order
    await env.DB.prepare("UPDATE product_variants SET price_paise = 1 WHERE id = ?").bind(v).run()
    expect((await order(res.body.orderId)).total_paise).toBe(200000)
  })

  it("needs a signed-in buyer, a non-empty cart and a valid address", async () => {
    mockRazorpay()
    expect((await client("a").post("/checkout/orders", { address: ADDRESS })).status).toBe(401)
    const empty = await buyerWithCart("a", "e@example.com", [])
    expect((await pay(empty)).status).toBe(409)
    const p = await makeProduct(a, "p")
    const c = await buyerWithCart("a", "c@example.com", [[await variantOf(p), 1]])
    expect((await c.post("/checkout/orders", { address: { ...ADDRESS, postalCode: "12" } })).status).toBe(400)
  })

  it("refuses a cart whose items changed (sold out) without creating anything", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 3 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "c@example.com", [[v, 2]])
    await env.DB.prepare("UPDATE product_variants SET stock = 0 WHERE id = ?").bind(v).run()
    expect((await pay(c)).status).toBe(409)
    expect((await env.DB.prepare("SELECT count(*) n FROM orders").first<{ n: number }>())!.n).toBe(0)
  })

  it("two buyers racing for the last unit: exactly one wins, stock ends at 0", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "last", { stock: 1 })
    const v = await variantOf(p)
    const [c1, c2] = [await buyerWithCart("a", "one@example.com", [[v, 1]]), await buyerWithCart("a", "two@example.com", [[v, 1]])]
    const [r1, r2] = await Promise.all([pay(c1), pay(c2)])
    expect([r1.status, r2.status].sort()).toEqual([201, 409])
    expect(await stockOf(v)).toBe(0)
    expect((await env.DB.prepare("SELECT count(*) n FROM orders").first<{ n: number }>())!.n).toBe(1)
  })

  it("gives stock back if Razorpay cannot create the order", async () => {
    mockRazorpay({ failCreate: true })
    const p = await makeProduct(a, "p", { stock: 4 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "c@example.com", [[v, 3]])
    expect((await pay(c)).status).toBe(502)
    expect(await stockOf(v)).toBe(4)
    expect((await env.DB.prepare("SELECT status FROM orders").first<{ status: string }>())!.status).toBe("cancelled")
  })

  it("clicking Pay again releases the earlier unpaid order instead of stacking reservations", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 5 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "c@example.com", [[v, 2]])
    const first = await pay(c)
    const second = await pay(c)
    expect(await stockOf(v)).toBe(3) // only ONE reservation outstanding
    expect((await order(first.body.orderId)).status).toBe("cancelled")
    expect((await order(second.body.orderId)).status).toBe("pending")
  })

  it("buyers cannot see or verify each other's orders", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 5 })
    const v = await variantOf(p)
    const mine = await buyerWithCart("a", "me@example.com", [[v, 1]])
    const other = await buyerWithCart("a", "other@example.com", [])
    const { body } = await pay(mine)
    expect((await mine.get(`/checkout/orders/${body.orderId}`)).status).toBe(200)
    expect((await other.get(`/checkout/orders/${body.orderId}`)).status).toBe(404)
  })
})

describe("expiry", () => {
  it("cron releases stock exactly once, however often it runs", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 5 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "c@example.com", [[v, 2]])
    const { body } = await pay(c)
    await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ?").bind(Date.now() - 1000, body.orderId).run()
    expect(await expireStaleOrders(env.DB)).toBe(1)
    expect(await expireStaleOrders(env.DB)).toBe(0)
    expect(await stockOf(v)).toBe(5)
    expect((await order(body.orderId)).status).toBe("cancelled")
  })

  it("does not touch orders that are paid or not yet expired", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 5 })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", "c@example.com", [[v, 1]])
    await pay(c)
    expect(await expireStaleOrders(env.DB)).toBe(0)
    expect(await stockOf(v)).toBe(4)
  })
})

describe("payment confirmation", () => {
  async function pending(slug = "p", stock = 5, qty = 1) {
    const p = await makeProduct(a, slug, { price: 50000, stock })
    const v = await variantOf(p)
    const c = await buyerWithCart("a", `${slug}@example.com`, [[v, qty]])
    const { body } = await pay(c)
    return { c, v, id: body.orderId as string, o: (await order(body.orderId)) as { razorpay_order_id: string; total_paise: number } }
  }

  it("webhook marks the order paid once, clears the cart and emails once; a replay does nothing", async () => {
    mockRazorpay()
    const mail = captureEmails()
    const { c, id, o } = await pending()
    const before = mail.count() // registration already sent a verification email
    const eventId = "evt_1"
    expect((await webhook("payment.captured", captured(o), eventId)).status).toBe(200)
    expect(await order(id)).toMatchObject({ status: "paid", razorpay_payment_id: "pay_ok1" })
    expect((await c.get("/cart")).body.lines).toHaveLength(0)
    expect(mail.count() - before).toBe(1)
    const replay = await webhook("payment.captured", captured(o), eventId)
    expect((await replay.json()) as object).toMatchObject({ duplicate: true })
    // a different event id for the same payment (Razorpay also sends order.paid) must not double-process
    await webhook("order.paid", captured(o), "evt_2")
    expect(mail.count() - before).toBe(1)
    mail.restore()
  })

  it("rejects bad signatures and wrong amounts; the order stays pending", async () => {
    mockRazorpay()
    const { id, o } = await pending()
    expect((await webhook("payment.captured", captured(o), "evt_x", "wrong-secret")).status).toBe(401)
    await webhook("payment.captured", { ...captured(o), amount: 100 }, "evt_y")
    expect((await order(id)).status).toBe("pending")
    expect((await env.DB.prepare("SELECT action FROM audit_log WHERE action = 'payment.amount_mismatch'").first())).not.toBeNull()
  })

  it("ignores authorized-but-not-captured payments", async () => {
    mockRazorpay()
    const { id, o } = await pending()
    await webhook("payment.captured", { ...captured(o), status: "authorized" }, "evt_a")
    expect((await order(id)).status).toBe("pending")
  })

  it("browser verify: good signature + Razorpay says captured => paid", async () => {
    mockRazorpay({ payment: (pid) => ({ id: pid, order_id: "order_test1", amount: 50000, status: "captured" }) })
    const { c, id, o } = await pending()
    const sig = await hmac("fake-key-secret", `${o.razorpay_order_id}|pay_ok1`)
    const res = await c.post(`/checkout/orders/${id}/verify`, { razorpay_order_id: o.razorpay_order_id, razorpay_payment_id: "pay_ok1", razorpay_signature: sig })
    expect(res.body).toMatchObject({ status: "paid" })
    expect((await order(id)).status).toBe("paid")
  })

  it("browser verify: tampered signature => 400; authorized-only => still pending", async () => {
    mockRazorpay({ payment: (pid) => ({ id: pid, order_id: "order_test1", amount: 50000, status: "authorized" }) })
    const { c, id, o } = await pending()
    const bad = await c.post(`/checkout/orders/${id}/verify`, { razorpay_order_id: o.razorpay_order_id, razorpay_payment_id: "pay_ok1", razorpay_signature: "f".repeat(64) })
    expect(bad.status).toBe(400)
    const sig = await hmac("fake-key-secret", `${o.razorpay_order_id}|pay_ok1`)
    const res = await c.post(`/checkout/orders/${id}/verify`, { razorpay_order_id: o.razorpay_order_id, razorpay_payment_id: "pay_ok1", razorpay_signature: sig })
    expect(res.status).toBe(202)
    expect((await order(id)).status).toBe("pending")
  })

  it("a payment landing after the order expired is honoured when stock is still there", async () => {
    mockRazorpay()
    const { id, v, o } = await pending("late", 5, 2)
    await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ?").bind(Date.now() - 1, id).run()
    await expireStaleOrders(env.DB)
    expect(await stockOf(v)).toBe(5)
    await webhook("payment.captured", captured(o), "evt_late")
    expect((await order(id)).status).toBe("paid")
    expect(await stockOf(v)).toBe(3)
  })

  it("a late payment for sold-out items is flagged for refund, not silently lost", async () => {
    mockRazorpay()
    const mail = captureEmails()
    const { id, v, o } = await pending("gone", 2, 2)
    await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ?").bind(Date.now() - 1, id).run()
    await expireStaleOrders(env.DB)
    await env.DB.prepare("UPDATE product_variants SET stock = 1 WHERE id = ?").bind(v).run() // someone else bought it
    const before = mail.count()
    await webhook("payment.captured", captured(o), "evt_gone")
    expect((await order(id)).status).toBe("cancelled")
    expect(await stockOf(v)).toBe(1) // untouched
    expect((await env.DB.prepare("SELECT meta FROM audit_log WHERE action = 'payment.needs_refund'").first<{ meta: string }>())!.meta).toContain("pay_ok1")
    expect((await order(id)).razorpay_payment_id).toBe("pay_ok1")
    expect(mail.count() - before).toBe(0) // no store admin in this fixture, and no customer confirmation
    mail.restore()
  })
})
