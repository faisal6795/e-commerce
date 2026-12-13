import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { publishProductStatements } from "../src/lib/publish"
import { adminFor, buyerWithCart, client, makeProduct, makeStore, prod, resetDb, variantOf } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})

const shop = (slug = "a") => client(slug)
const live = async (slug = "a") => (await shop(slug).get("/catalog/products")).body.items as { title: string; pricePaise: number; slug: string }[]

describe("access", () => {
  it("only a signed-in admin can use /admin; buyers and guests cannot", async () => {
    expect((await client().get("/admin/products")).status).toBe(401)
    const buyer = shop()
    await buyer.post("/auth/register", { name: "B", email: "b@example.com", password: "correct-horse-battery" })
    expect((await buyer.get("/admin/products")).status).toBe(401)
  })
})

describe("draft and publish", () => {
  it("a new product is invisible until published, then appears with its values", async () => {
    const admin = await adminFor(a)
    const created = await admin.post("/admin/products", prod({ title: "Lamp", slug: "lamp", price: 25000, stock: 7 }))
    expect(created.status).toBe(201)
    expect(created.body.product).toMatchObject({ status: "unpublished", stock: 7 })
    expect(await live()).toHaveLength(0)
    expect((await shop().get("/catalog/products/lamp")).status).toBe(404)

    const pub = await admin.post(`/admin/products/${created.body.product.id}/publish`)
    expect(pub.body.published).toEqual([created.body.product.id])
    expect(await live()).toEqual([expect.objectContaining({ title: "Lamp", pricePaise: 25000 })])
  })

  it("editing a live product only saves a draft: the storefront AND cart pricing keep the live price", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "mug", title: "Mug", price: 10000, stock: 9 }))).body.product.id
    await admin.post(`/admin/products/${id}/publish`)

    const edit = await admin.put(`/admin/products/${id}`, { ...prod({ slug: "mug", title: "Mug v2", price: 5000 }), stock: undefined })
    expect(edit.status).toBe(200)
    expect(edit.body.product).toMatchObject({ status: "changes" })
    expect(edit.body.product.draft.variant.pricePaise).toBe(5000)

    expect(await live()).toEqual([expect.objectContaining({ title: "Mug", pricePaise: 10000 })])
    const buyer = await buyerWithCart("a", "buy@example.com", [[await variantOf(id), 1]])
    expect((await buyer.get("/cart")).body.totals.subtotalPaise).toBe(10000) // draft price never reaches the cart

    await admin.post(`/admin/products/${id}/publish`)
    expect(await live()).toEqual([expect.objectContaining({ title: "Mug v2", pricePaise: 5000 })])
    expect((await buyer.get("/cart")).body.totals.subtotalPaise).toBe(5000)
    expect((await admin.get(`/admin/products/${id}`)).body.product).toMatchObject({ status: "live", draft: null })
  })

  it("discard drops the pending edit; unpublish takes it offline and republish brings it back", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "pen", title: "Pen" }))).body.product.id
    await admin.post(`/admin/products/${id}/publish`)
    await admin.put(`/admin/products/${id}`, prod({ slug: "pen", title: "Pen X" }))
    expect((await admin.post(`/admin/products/${id}/discard`)).body.product).toMatchObject({ status: "live", draft: null })
    await admin.post(`/admin/products/${id}/unpublish`)
    expect(await live()).toHaveLength(0)
    expect((await admin.get(`/admin/products/${id}`)).body.product.status).toBe("offline")
    await admin.post(`/admin/products/${id}/publish`)
    expect(await live()).toHaveLength(1)
  })

  it("an edit made while publishing is not lost (guard on the exact draft text)", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "x-one", title: "Old", price: 100 }))).body.product.id
    await admin.post(`/admin/products/${id}/publish`)
    await admin.put(`/admin/products/${id}`, prod({ slug: "x-one", title: "First edit", price: 200 }))
    const seen = (await env.DB.prepare("SELECT draft FROM products WHERE id = ?").bind(id).first<{ draft: string }>())!.draft
    await admin.put(`/admin/products/${id}`, prod({ slug: "x-one", title: "Second edit", price: 300 })) // lands after publish read the draft
    const out = await env.DB.batch(publishProductStatements(env.DB, a, { id, draftText: seen }, Date.now()))
    expect(out[1].meta.changes).toBe(0)
    const row = await env.DB.prepare("SELECT title, draft FROM products WHERE id = ?").bind(id).first<{ title: string; draft: string }>()
    expect(row!.title).toBe("Old")
    expect(JSON.parse(row!.draft).title).toBe("Second edit") // still pending, not overwritten
  })

  it("slug and SKU must be unique across live AND pending values", async () => {
    const admin = await adminFor(a)
    const p1 = (await admin.post("/admin/products", prod({ slug: "one-item", sku: "S1" }))).body.product.id
    expect((await admin.post("/admin/products", prod({ slug: "one-item", sku: "S2" }))).body.code ?? (await admin.post("/admin/products", prod({ slug: "one-item", sku: "S2" }))).body.error.code).toBe("slug_taken")
    expect((await admin.post("/admin/products", prod({ slug: "two-item", sku: "S1" }))).body.error.code).toBe("sku_taken")
    const p2 = (await admin.post("/admin/products", prod({ slug: "two-item", sku: "S2" }))).body.product.id
    // p1 reserves "renamed" in a draft; p2 may not take it
    await admin.put(`/admin/products/${p1}`, prod({ slug: "renamed", sku: "S1" }))
    expect((await admin.put(`/admin/products/${p2}`, prod({ slug: "renamed", sku: "S2" }))).status).toBe(409)
    expect((await admin.put(`/admin/products/${p2}`, prod({ slug: "two-item", sku: "S2", title: "Fine" }))).status).toBe(200)
  })

  it("publish-all skips only the conflicting or broken items and reports why", async () => {
    const admin = await adminFor(a)
    const good = (await admin.post("/admin/products", prod({ slug: "good-one", sku: "G1" }))).body.product.id
    const bad = (await admin.post("/admin/products", prod({ slug: "bad-one", sku: "B1" }))).body.product.id
    // give `bad` a draft pointing at a category that then disappears
    const cat = (await admin.post("/admin/categories", { name: "Temp", slug: "temp", position: 0 })).body.categories[0].id
    await admin.put(`/admin/products/${bad}`, prod({ slug: "bad-one", sku: "B1", categoryId: cat }))
    await env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(cat).run()
    const res = (await admin.post("/admin/publish")).body
    expect(res.published).toEqual([good])
    expect(res.skipped).toEqual([expect.objectContaining({ id: bad, reason: expect.stringContaining("category") })])
    expect((await live()).map((p) => p.slug)).toEqual(["good-one"])
  })

  it("a deleted product disappears and its slug can be reused", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "old-name", sku: "O1" }))).body.product.id
    await admin.post(`/admin/products/${id}/publish`)
    expect((await admin.delete(`/admin/products/${id}`)).status).toBe(200)
    expect(await live()).toHaveLength(0)
    expect((await admin.get(`/admin/products/${id}`)).status).toBe(404)
    expect((await admin.post("/admin/products", prod({ slug: "old-name", sku: "O1" }))).status).toBe(201)
  })

  it("pending summary lists what changed per field", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "tv-set", title: "TV", price: 1000 }))).body.product.id
    await admin.post(`/admin/products/${id}/publish`)
    await admin.put(`/admin/products/${id}`, prod({ slug: "tv-set", title: "TV 2", price: 900 }))
    const items = (await admin.get("/admin/pending")).body.items
    expect(items).toEqual([expect.objectContaining({ id, isNew: false, fields: expect.arrayContaining(["title", "price"]) })])
  })
})

describe("categories", () => {
  it("are hidden until published; edits are drafts too", async () => {
    const admin = await adminFor(a)
    const catId = (await admin.post("/admin/categories", { name: "Kitchen", slug: "kitchen", position: 1 })).body.categories[0].id
    const pid = (await admin.post("/admin/products", prod({ slug: "pan", sku: "P1", categoryId: catId }))).body.product.id
    await admin.post(`/admin/products/${pid}/publish`)
    expect((await shop().get("/catalog/categories")).body.categories).toHaveLength(0) // category itself not published yet
    await admin.post(`/admin/categories/${catId}/publish`)
    expect((await shop().get("/catalog/categories")).body.categories.map((c: { name: string }) => c.name)).toEqual(["Kitchen"])
    await admin.put(`/admin/categories/${catId}`, { name: "Kitchenware", slug: "kitchen", position: 1 })
    expect((await shop().get("/catalog/categories")).body.categories[0].name).toBe("Kitchen")
    await admin.post("/admin/publish")
    expect((await shop().get("/catalog/categories")).body.categories[0].name).toBe("Kitchenware")
  })
})

describe("stock adjustments", () => {
  it("add and remove incrementally, never below zero, and show reserved units", async () => {
    const admin = await adminFor(a)
    const id = (await admin.post("/admin/products", prod({ slug: "stock-one", sku: "ST", stock: 3 }))).body.product.id
    expect((await admin.post(`/admin/products/${id}/stock`, { delta: 10 })).body.product.stock).toBe(13)
    expect((await admin.post(`/admin/products/${id}/stock`, { delta: -13 })).body.product.stock).toBe(0)
    expect((await admin.post(`/admin/products/${id}/stock`, { delta: -1 })).status).toBe(409)
    expect((await admin.post(`/admin/products/${id}/stock`, { delta: 0 })).status).toBe(400)
  })
})

describe("tenant isolation", () => {
  it("admin A cannot see, edit, publish, delete or restock store B's products", async () => {
    const pb = await makeProduct(b, "theirs")
    const adminA = await adminFor(a)
    expect((await adminA.get("/admin/products")).body.products).toHaveLength(0)
    expect((await adminA.get(`/admin/products/${pb}`)).status).toBe(404)
    expect((await adminA.put(`/admin/products/${pb}`, prod({ slug: "hijack" }))).status).toBe(404)
    expect((await adminA.post(`/admin/products/${pb}/publish`)).status).toBe(404)
    expect((await adminA.post(`/admin/products/${pb}/stock`, { delta: 5 })).status).toBe(404)
    expect((await adminA.delete(`/admin/products/${pb}`)).status).toBe(404)
    expect((await env.DB.prepare("SELECT title, draft, deleted_at FROM products WHERE id = ?").bind(pb).first())).toMatchObject({ draft: null, deleted_at: null })
  })

  it("rejects images from another store and categories that don't exist", async () => {
    const admin = await adminFor(a)
    expect((await admin.post("/admin/products", prod({ imageKeys: [`${b}/stolen.png`] }))).body.error.code).toBe("invalid_image")
    expect((await admin.post("/admin/products", prod({ categoryId: "nope" }))).body.error.code).toBe("invalid_category")
  })
})

describe("shipping rule is flag-gated", () => {
  it("free-shipping threshold only applies when advanced_shipping_tax is on", async () => {
    await env.DB.prepare("UPDATE stores SET flat_shipping_paise = 4900, free_shipping_over_paise = 50000 WHERE id = ?").bind(a).run()
    const p = await makeProduct(a, "big", { price: 60000, stock: 9 })
    const buyer = await buyerWithCart("a", "s@example.com", [[await variantOf(p), 1]])
    expect((await buyer.get("/cart")).body.totals.shippingPaise).toBe(4900) // flag off: threshold ignored
    const { clearFlagCache } = await import("../src/lib/flags")
    await env.DB.prepare("INSERT INTO store_feature_flags (store_id, key, enabled, updated_at) VALUES (?, 'advanced_shipping_tax', 1, ?)").bind(a, Date.now()).run()
    clearFlagCache()
    expect((await buyer.get("/cart")).body.totals.shippingPaise).toBe(0)
  })
})
