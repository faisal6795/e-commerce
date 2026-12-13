import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { client, makeProduct, makeStore, registerBuyer, resetDb, variantOf, PASSWORD } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})
const add = (c: ReturnType<typeof client>, variantId: string, quantity = 1, extra: object = {}) => c.post("/cart/items", { variantId, quantity, ...extra })

describe("cart", () => {
  it("guest adds items; totals come from live prices and ignore client-sent prices", async () => {
    const p = await makeProduct(a, "p", { price: 25000, stock: 9 })
    const c = client("a")
    const res = await add(c, await variantOf(p), 2, { unitPricePaise: 1, price: 1, taxBps: 0 })
    expect(res.status).toBe(200)
    expect(res.body.lines[0]).toMatchObject({ quantity: 2, unitPricePaise: 25000 })
    expect(res.body.totals.subtotalPaise).toBe(50000)
    expect((await c.get("/cart")).body.itemCount).toBe(2)
  })

  it("adding the same variant again increases quantity, capped by stock and the per-line limit", async () => {
    const p = await makeProduct(a, "p", { stock: 4 })
    const c = client("a")
    const v = await variantOf(p)
    await add(c, v, 3)
    expect((await add(c, v, 3)).body.lines[0].quantity).toBe(4)
    const q = await makeProduct(a, "q", { stock: 500 })
    const vq = await variantOf(q)
    await add(c, vq, 10)
    expect((await add(c, vq, 10)).body.lines.find((l: { variantId: string }) => l.variantId === vq).quantity).toBe(10)
  })

  it("set quantity and remove", async () => {
    const p = await makeProduct(a, "p", { stock: 9 })
    const c = client("a")
    const v = await variantOf(p)
    await add(c, v, 1)
    expect((await c.patch(`/cart/items/${v}`, { quantity: 5 })).body.lines[0].quantity).toBe(5)
    expect((await c.patch(`/cart/items/${v}`, { quantity: 0 })).body.lines).toHaveLength(0)
    await add(c, v, 1)
    expect((await c.delete(`/cart/items/${v}`)).body.lines).toHaveLength(0)
  })

  it("refuses unavailable items: out of stock, unpublished, deleted, other store, non-default variant when flag off", async () => {
    const c = client("a")
    expect((await add(c, await variantOf(await makeProduct(a, "oos", { stock: 0 })))).status).toBe(409)
    expect((await add(c, await variantOf(await makeProduct(a, "hid", { published: false })))).status).toBe(404)
    expect((await add(c, await variantOf(await makeProduct(a, "del", { deleted: true })))).status).toBe(404)
    expect((await add(c, await variantOf(await makeProduct(b, "other")))).status).toBe(404)
    const pid = await makeProduct(a, "multi")
    await env.DB.prepare("INSERT INTO product_variants (id, store_id, product_id, sku, title, options, price_paise, tax_bps, stock, is_default, position, created_at, updated_at) VALUES ('v-large-xxxxxxxx',?,?,?,?,?,?,?,?,?,?,?,?)").bind(a, pid, "SKU-L", "Large", "{}", 100, 1800, 5, 0, 1, 1, 1).run()
    expect((await add(c, "v-large-xxxxxxxx")).status).toBe(404)
  })

  it("validates input", async () => {
    const c = client("a")
    expect((await c.post("/cart/items", { variantId: "x".repeat(20), quantity: 0 })).status).toBe(400)
    expect((await c.post("/cart/items", { variantId: "x".repeat(20), quantity: 11 })).status).toBe(400)
  })

  it("a cart cookie from store A is not honoured by store B", async () => {
    const p = await makeProduct(a, "p")
    const ca = client("a")
    await add(ca, await variantOf(p))
    const cb = client("b")
    for (const [k, v] of ca.jar) cb.jar.set(k, v)
    expect((await cb.get("/cart")).body.lines).toHaveLength(0)
  })

  it("flags lines that became unavailable or lack stock, and prices only what can be bought", async () => {
    const p1 = await makeProduct(a, "p1", { price: 10000, stock: 5 })
    const p2 = await makeProduct(a, "p2", { price: 20000, stock: 5 })
    const c = client("a")
    const [v1, v2] = [await variantOf(p1), await variantOf(p2)]
    await add(c, v1, 3)
    await add(c, v2, 1)
    await env.DB.prepare("UPDATE product_variants SET stock = 1 WHERE id = ?").bind(v1).run()
    await env.DB.prepare("UPDATE products SET is_published = 0 WHERE id = ?").bind(p2).run()
    const body = (await c.get("/cart")).body
    expect(body.hasIssues).toBe(true)
    expect(body.lines.map((l: { issue: string }) => l.issue).sort()).toEqual(["limited_stock", "unavailable"])
    expect(body.totals.subtotalPaise).toBe(10000) // 1 unit of v1 only
  })

  it("guest cart merges into the account on login AND on register", async () => {
    const p = await makeProduct(a, "p", { stock: 20 })
    const q = await makeProduct(a, "q", { stock: 20 })
    const [vp, vq] = [await variantOf(p), await variantOf(q)]

    // register path: guest cart becomes the new account's cart
    const c1 = client("a")
    await add(c1, vp, 2)
    expect((await registerBuyer(c1, "new@example.com")).status).toBe(201)
    expect((await c1.get("/cart")).body.itemCount).toBe(2)

    // login path: an account that already has a cart gets the guest items summed in
    const c2 = client("a")
    await add(c2, vp, 3)
    await add(c2, vq, 1)
    expect((await c2.post("/auth/login", { email: "new@example.com", password: PASSWORD })).status).toBe(200)
    const body = (await c2.get("/cart")).body
    expect(Object.fromEntries(body.lines.map((l: { variantId: string; quantity: number }) => [l.variantId, l.quantity]))).toEqual({ [vp]: 5, [vq]: 1 })
    expect(c2.jar.has("ecom_cart")).toBe(false)
    expect((await env.DB.prepare("SELECT count(*) n FROM carts WHERE customer_id IS NULL").first<{ n: number }>())!.n).toBe(0)

    // the account cart follows the buyer to a fresh browser
    const c3 = client("a")
    await c3.post("/auth/login", { email: "new@example.com", password: PASSWORD })
    expect((await c3.get("/cart")).body.itemCount).toBe(6)
  })
})
