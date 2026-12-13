import { SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { client, makeCategory, makeProduct, makeStaff, makeStore, PASSWORD, resetDb } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
})

const list = (slug: string, qs = "") => client(slug).get(`/catalog/products${qs}`)
const titles = (r: { body: { items: { title: string }[] } }) => r.body.items.map((i) => i.title)

describe("catalog visibility", () => {
  it("lists only live products of this store; hides unpublished, deleted and other stores", async () => {
    await makeProduct(a, "live", { title: "Live" })
    await makeProduct(a, "hidden", { title: "Hidden", published: false })
    await makeProduct(a, "gone", { title: "Gone", deleted: true })
    await makeProduct(b, "other", { title: "Other store" })
    expect(titles(await list("a"))).toEqual(["Live"])
    expect(titles(await list("b"))).toEqual(["Other store"])
  })

  it("never leaks pending draft edits: live columns only", async () => {
    await makeProduct(a, "p", { title: "Live title", price: 5000, draft: { title: "SECRET DRAFT", pricePaise: 1 } })
    const res = await list("a")
    expect(JSON.stringify(res.body)).not.toContain("SECRET DRAFT")
    expect(res.body.items[0]).toMatchObject({ title: "Live title", pricePaise: 5000 })
  })

  it("requires a store, and 404s unknown or suspended stores", async () => {
    expect((await client().get("/catalog/products")).status).toBe(400)
    expect((await client("nope").get("/catalog/products")).status).toBe(404)
    await makeStore("s", "suspended")
    expect((await client("s").get("/catalog/products")).status).toBe(404)
  })
})

describe("listing", () => {
  it("filters by category and ignores unpublished categories", async () => {
    const shoes = await makeCategory(a, "shoes")
    const draftCat = await makeCategory(a, "draft-cat", false)
    await makeProduct(a, "s1", { title: "Sneaker", categoryId: shoes })
    await makeProduct(a, "x1", { title: "Mystery", categoryId: draftCat })
    expect(titles(await list("a", "?category=shoes"))).toEqual(["Sneaker"])
    expect((await list("a", "?category=draft-cat")).body.total).toBe(0)
    const cats = (await client("a").get("/catalog/categories")).body.categories
    expect(cats.map((c: { slug: string }) => c.slug)).toEqual(["shoes"])
  })

  it("searches title and description, treating % and _ literally", async () => {
    await makeProduct(a, "1", { title: "Blue Mug", description: "ceramic" })
    await makeProduct(a, "2", { title: "Red Pan", description: "non-stick, 100% steel" })
    await makeProduct(a, "3", { title: "Plain", description: "nothing" })
    expect(titles(await list("a", "?q=mug"))).toEqual(["Blue Mug"])
    expect(titles(await list("a", "?q=ceramic"))).toEqual(["Blue Mug"])
    expect(titles(await list("a", "?q=100%25"))).toEqual(["Red Pan"])
    expect((await list("a", "?q=%25")).body.total).toBe(1) // a bare % must not match everything
    expect((await list("a", "?q=_")).body.total).toBe(0)
  })

  it("sorts by price and name, and filters in-stock only", async () => {
    await makeProduct(a, "1", { title: "B", price: 300, at: 1 })
    await makeProduct(a, "2", { title: "A", price: 100, at: 2, stock: 0 })
    await makeProduct(a, "3", { title: "C", price: 200, at: 3 })
    expect(titles(await list("a", "?sort=price_asc"))).toEqual(["A", "C", "B"])
    expect(titles(await list("a", "?sort=price_desc"))).toEqual(["B", "C", "A"])
    expect(titles(await list("a", "?sort=name"))).toEqual(["A", "B", "C"])
    expect(titles(await list("a", "?sort=newest"))).toEqual(["C", "A", "B"])
    expect(titles(await list("a", "?inStock=1"))).toEqual(["C", "B"])
    expect((await list("a")).body.items.find((i: { title: string }) => i.title === "A").inStock).toBe(false)
  })

  it("paginates 12 per page and rejects bad parameters", async () => {
    for (let i = 0; i < 14; i++) await makeProduct(a, `p${i}`, { title: `P${String(i).padStart(2, "0")}`, at: 100 + i })
    const p1 = await list("a", "?sort=name")
    expect(p1.body).toMatchObject({ total: 14, page: 1, pageSize: 12, pages: 2 })
    expect(p1.body.items).toHaveLength(12)
    expect((await list("a", "?sort=name&page=2")).body.items).toHaveLength(2)
    expect((await list("a", "?sort=bogus")).status).toBe(400)
    expect((await list("a", "?page=0")).status).toBe(400)
  })
})

describe("home and product page", () => {
  it("home returns categories with counts, featured and newest", async () => {
    const cat = await makeCategory(a, "c")
    await makeCategory(a, "empty")
    await makeProduct(a, "f", { featured: true, categoryId: cat })
    await makeProduct(a, "n")
    const { body } = await client("a").get("/catalog/home")
    expect(body.categories).toEqual([expect.objectContaining({ slug: "c", productCount: 1 })])
    expect(body.featured).toHaveLength(1)
    expect(body.newest).toHaveLength(2)
  })

  it("product page: details, related items, sale price; 404 for hidden or other-store products", async () => {
    const cat = await makeCategory(a, "c")
    await makeProduct(a, "main", { title: "Main", price: 8000, compareAt: 10000, categoryId: cat })
    await makeProduct(a, "rel", { title: "Related", categoryId: cat })
    await makeProduct(a, "hid", { published: false })
    const ok = await client("a").get("/catalog/products/main")
    expect(ok.body.product).toMatchObject({ title: "Main", pricePaise: 8000, compareAtPaise: 10000, inStock: true })
    expect(ok.body.product.related.map((r: { slug: string }) => r.slug)).toEqual(["rel"])
    expect((await client("a").get("/catalog/products/hid")).status).toBe(404)
    expect((await client("b").get("/catalog/products/main")).status).toBe(404)
  })

  it("flags low stock without revealing exact stock when plentiful", async () => {
    await makeProduct(a, "low", { stock: 3 })
    await makeProduct(a, "plenty", { stock: 500 })
    await makeProduct(a, "out", { stock: 0 })
    expect((await client("a").get("/catalog/products/low")).body.product.lowStock).toBe(3)
    expect((await client("a").get("/catalog/products/plenty")).body.product.lowStock).toBeNull()
    const out = (await client("a").get("/catalog/products/out")).body.product
    expect(out).toMatchObject({ inStock: false, lowStock: null })
  })

  it("shows only the default variant unless the product_variants flag is on", async () => {
    const pid = await makeProduct(a, "v")
    await env.DB.prepare("INSERT INTO product_variants (id, store_id, product_id, sku, title, options, price_paise, tax_bps, stock, is_default, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), a, pid, "SKU-v-L", "Large", '{"size":"L"}', 12000, 1800, 4, 0, 1, 1, 1).run()
    expect((await client("a").get("/catalog/products/v")).body.product.variants).toHaveLength(1)
    const root = client()
    await makeStaff("superadmin", "r@example.com", null)
    await root.post("/staff/auth/login", { email: "r@example.com", password: PASSWORD })
    await root.put(`/superadmin/stores/${a}/flags/product_variants`, { enabled: true })
    const v = (await client("a").get("/catalog/products/v")).body.product.variants
    expect(v.map((x: { title: string }) => x.title)).toEqual(["Default", "Large"])
  })
})

describe("media route", () => {
  it("serves stored objects with long-lived caching and refuses malformed keys", async () => {
    const file = "abc.png"
    await env.IMAGES.put(`${a}/${file}`, "img-bytes", { httpMetadata: { contentType: "image/png" } })
    const ok = await SELF.fetch(`http://api.test/media/${a}/${file}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get("content-type")).toBe("image/png")
    expect(ok.headers.get("cache-control")).toContain("immutable")
    expect((await SELF.fetch(`http://api.test/media/${a}/missing.png`)).status).toBe(404)
    expect((await SELF.fetch(`http://api.test/media/not-a-store/${file}`)).status).toBe(404)
    expect((await SELF.fetch(`http://api.test/media/${a}/..%2Fsecret`)).status).toBe(404)
  })
})
