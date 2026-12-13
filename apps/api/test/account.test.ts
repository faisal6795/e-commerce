import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ADDRESS, PASSWORD, buyerWithCart, client, makeProduct, makeStore, mockRazorpay, registerBuyer, resetDb, variantOf } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
afterEach(() => vi.restoreAllMocks())

async function buyer(slug = "a", email = "me@example.com") {
  const c = client(slug)
  await registerBuyer(c, email)
  return c
}
const addr = (o: object = {}) => ({ ...ADDRESS, ...o })

describe("account access", () => {
  it("requires sign-in for every account route", async () => {
    const c = client("a")
    for (const p of ["/account/profile", "/account/orders", "/account/addresses"]) expect((await c.get(p)).status).toBe(401)
  })
})

describe("profile and password", () => {
  it("updates name and phone, and clears the phone", async () => {
    const c = await buyer()
    expect((await c.patch("/account/profile", { name: "New Name", phone: "9876543210" })).body.user).toMatchObject({ name: "New Name", phone: "9876543210" })
    expect((await c.patch("/account/profile", { name: "New Name", phone: "" })).body.user.phone).toBeNull()
    expect((await c.patch("/account/profile", { name: "", phone: "" })).status).toBe(400)
  })

  it("changing the password needs the current one, signs out other devices, keeps this one", async () => {
    const c1 = await buyer()
    const c2 = client("a")
    await c2.post("/auth/login", { email: "me@example.com", password: PASSWORD })
    expect((await c1.post("/account/change-password", { currentPassword: "wrong-password", newPassword: "brand-new-pass-1" })).status).toBe(400)
    expect((await c1.post("/account/change-password", { currentPassword: PASSWORD, newPassword: "brand-new-pass-1" })).status).toBe(200)
    expect((await c1.get("/account/profile")).status).toBe(200) // this device continues
    expect((await c2.get("/account/profile")).status).toBe(401) // the other is signed out
    expect((await client("a").post("/auth/login", { email: "me@example.com", password: PASSWORD })).status).toBe(401)
    expect((await client("a").post("/auth/login", { email: "me@example.com", password: "brand-new-pass-1" })).status).toBe(200)
  })
})

describe("saved addresses", () => {
  it("first address becomes default; setting another default moves the flag", async () => {
    const c = await buyer()
    const first = (await c.post("/account/addresses", addr({ label: "Home" }))).body.addresses
    expect(first).toHaveLength(1)
    expect(first[0].isDefault).toBe(true)
    const second = (await c.post("/account/addresses", addr({ line1: "99 Other Street", label: "Work" }))).body.addresses
    expect(second.filter((x: { isDefault: boolean }) => x.isDefault)).toHaveLength(1)
    const work = second.find((x: { label: string }) => x.label === "Work")
    const after = (await c.post(`/account/addresses/${work.id}/default`)).body.addresses
    expect(after.find((x: { isDefault: boolean }) => x.isDefault).label).toBe("Work")
  })

  it("edits and deletes; deleting the default promotes another", async () => {
    const c = await buyer()
    await c.post("/account/addresses", addr({ label: "Home" }))
    const list = (await c.post("/account/addresses", addr({ line1: "99 Other Street", label: "Work" }))).body.addresses
    const home = list.find((x: { label: string }) => x.label === "Home")
    expect((await c.put(`/account/addresses/${home.id}`, addr({ label: "Home", city: "Mumbai" }))).body.addresses.find((x: { id: string }) => x.id === home.id).city).toBe("Mumbai")
    const left = (await c.delete(`/account/addresses/${home.id}`)).body.addresses
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({ label: "Work", isDefault: true })
  })

  it("validates input and caps the number saved", async () => {
    const c = await buyer()
    expect((await c.post("/account/addresses", addr({ postalCode: "abc" }))).status).toBe(400)
    for (let i = 0; i < 10; i++) expect((await c.post("/account/addresses", addr({ line1: `Street number ${i}` }))).status).toBe(201)
    expect((await c.post("/account/addresses", addr({ line1: "One too many" }))).status).toBe(409)
  })

  it("are private to the buyer and the store", async () => {
    const mine = await buyer("a", "mine@example.com")
    const id = (await mine.post("/account/addresses", addr())).body.addresses[0].id
    const other = await buyer("a", "other@example.com")
    expect((await other.get("/account/addresses")).body.addresses).toHaveLength(0)
    expect((await other.put(`/account/addresses/${id}`, addr({ city: "Hacked" }))).status).toBe(404)
    expect((await other.delete(`/account/addresses/${id}`)).status).toBe(404)
    expect((await other.post(`/account/addresses/${id}/default`)).status).toBe(404)
    expect((await env.DB.prepare("SELECT city FROM addresses WHERE id = ?").bind(id).first<{ city: string }>())!.city).toBe("Pune")
    const storeB = await buyer("b", "mine@example.com") // same email, different store = different account
    expect((await storeB.get("/account/addresses")).body.addresses).toHaveLength(0)
  })
})

describe("order history", () => {
  async function paidOrder(slug: string, email: string) {
    mockRazorpay()
    const p = await makeProduct(a, slug, { title: `Item ${slug}`, price: 50000, stock: 9 })
    const c = await buyerWithCart("a", email, [[await variantOf(p), 2]])
    const o = await c.post("/checkout/orders", { address: ADDRESS, saveAddress: true })
    return { c, id: o.body.orderId as string }
  }
  const markPaid = (id: string, status = "paid") => env.DB.prepare("UPDATE orders SET status = ?, razorpay_payment_id = ?, paid_at = ? WHERE id = ?").bind(status, `pay_${id.slice(0, 8)}`, Date.now(), id).run()

  it("lists paid orders with item summary and hides unpaid checkouts", async () => {
    const { c, id } = await paidOrder("one", "me@example.com")
    expect((await c.get("/account/orders")).body.orders).toHaveLength(0) // still pending payment
    await markPaid(id)
    const { orders } = (await c.get("/account/orders")).body
    expect(orders).toEqual([expect.objectContaining({ id, status: "paid", itemCount: 2, firstTitle: "Item one", totalPaise: 100000 })])
  })

  it("shows order detail with snapshot items, totals and address; 404 for someone else's order", async () => {
    const { c, id } = await paidOrder("two", "me@example.com")
    await markPaid(id, "shipped")
    await env.DB.prepare("UPDATE orders SET tracking_number = 'TRK123' WHERE id = ?").bind(id).run()
    const o = (await c.get(`/account/orders/${id}`)).body.order
    expect(o).toMatchObject({ status: "shipped", trackingNumber: "TRK123", subtotalPaise: 100000, items: [{ title: "Item two", quantity: 2, unitPricePaise: 50000 }], shippingAddress: { city: "Pune" } })
    const other = await buyer("a", "other@example.com")
    expect((await other.get(`/account/orders/${id}`)).status).toBe(404)
    expect((await client("a").get(`/account/orders/${id}`)).status).toBe(401)
  })

  it("an expired order shows only if money was taken on it (so a refund is visible)", async () => {
    const { c, id } = await paidOrder("three", "me@example.com")
    await env.DB.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").bind(id).run()
    expect((await c.get("/account/orders")).body.orders).toHaveLength(0)
    await env.DB.prepare("UPDATE orders SET razorpay_payment_id = 'pay_x' WHERE id = ?").bind(id).run()
    expect((await c.get("/account/orders")).body.orders).toHaveLength(1)
  })

  it("checkout saves the address once (no duplicates) as the default", async () => {
    mockRazorpay()
    const p = await makeProduct(a, "p", { stock: 20 })
    const c = await buyerWithCart("a", "me@example.com", [[await variantOf(p), 1]])
    await c.post("/checkout/orders", { address: ADDRESS, saveAddress: true })
    await c.post("/checkout/orders", { address: ADDRESS, saveAddress: true })
    const list = (await c.get("/account/addresses")).body.addresses
    expect(list).toHaveLength(1)
    expect(list[0].isDefault).toBe(true)
  })
})
