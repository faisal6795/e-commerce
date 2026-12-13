import { Hono } from "hono"
import { categoryDraftSchema, createProductSchema, productDraftSchema, stockAdjustSchema, type AdminCategoryRow, type AdminProductDetail, type AdminProductRow } from "@ecom/shared"
import { adminStore, requireStaff } from "../auth/middleware"
import { isCheckViolation, isUniqueViolation } from "../db"
import type { AppEnv } from "../env"
import { body, fail } from "../lib/http"
import {
  categoryDraft, categoryLive, draftOf, effectiveOf, liveOf, loadCategories, loadProducts, publishCatalog, statusOf, type ProductRec,
} from "../lib/publish"
import { audit, revalidateStorefront } from "../lib/revalidate"

export const adminCatalog = new Hono<AppEnv>()
adminCatalog.use("*", requireStaff("admin", "superadmin"), adminStore)

const row = (p: ProductRec): AdminProductRow => {
  const e = effectiveOf(p)
  return { id: p.id, status: statusOf(p), title: e.title, slug: e.slug, pricePaise: e.variant.pricePaise, stock: p.stock, reserved: p.reserved, categoryId: e.categoryId, image: e.imageKeys[0] ?? null, hasChanges: p.draftText !== null, updatedAt: p.updatedAt }
}
const detail = (p: ProductRec): AdminProductDetail => ({ id: p.id, status: statusOf(p), variantId: p.variantId, live: liveOf(p), draft: draftOf(p), effective: effectiveOf(p), stock: p.stock, reserved: p.reserved })

async function mustFind(c: Parameters<typeof adminStore>[0], id: string) {
  return (await loadProducts(c.env.DB, c.get("store").id)).find((p) => p.id === id) ?? null
}

/** Rules that must hold for a draft/new product to be saved: unique slug+SKU (live AND pending values), real category, own-store images. */
async function validateDraft(c: Parameters<typeof adminStore>[0], d: { slug: string; categoryId: string | null; imageKeys: string[]; variant: { sku: string } }, selfId: string | null) {
  const store = c.get("store")
  const all = await loadProducts(c.env.DB, store.id)
  const others = all.filter((p) => p.id !== selfId)
  if (others.some((p) => effectiveOf(p).slug === d.slug || p.slug === d.slug)) return fail(c, 409, "slug_taken", "Another product already uses this address (slug)")
  if (others.some((p) => effectiveOf(p).variant.sku === d.variant.sku || p.sku === d.variant.sku)) return fail(c, 409, "sku_taken", "Another product already uses this SKU")
  if (d.categoryId) {
    const cats = await loadCategories(c.env.DB, store.id)
    if (!cats.some((k) => k.id === d.categoryId)) return fail(c, 400, "invalid_category", "That category does not exist")
  }
  if (d.imageKeys.some((k) => !k.startsWith(`${store.id}/`))) return fail(c, 400, "invalid_image", "An image does not belong to this store")
  return null
}

adminCatalog.get("/products", async (c) => {
  const q = c.req.query("q")?.trim().toLowerCase()
  const status = c.req.query("status")
  let rows = (await loadProducts(c.env.DB, c.get("store").id)).map(row)
  if (q) rows = rows.filter((r) => r.title.toLowerCase().includes(q) || r.slug.includes(q))
  if (status) rows = rows.filter((r) => (status === "pending" ? r.hasChanges || r.status === "unpublished" : r.status === status))
  return c.json({ products: rows })
})

adminCatalog.get("/products/:id", async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  return p ? c.json({ product: detail(p) }) : fail(c, 404, "not_found", "Product not found")
})

adminCatalog.post("/products", body(createProductSchema), async (c) => {
  const store = c.get("store")
  const { stock, ...d } = c.req.valid("json")
  const bad = await validateDraft(c, d, null)
  if (bad) return bad
  const id = crypto.randomUUID()
  const now = Date.now()
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO products (id, store_id, slug, title, description, category_id, image_keys, is_published, is_featured, draft, created_at, updated_at) VALUES (?,?,?,?,?,?,?,0,?,NULL,?,?)")
        .bind(id, store.id, d.slug, d.title, d.description, d.categoryId, JSON.stringify(d.imageKeys), d.isFeatured ? 1 : 0, now, now),
      c.env.DB.prepare("INSERT INTO product_variants (id, store_id, product_id, sku, title, options, price_paise, compare_at_paise, tax_bps, stock, is_default, position, created_at, updated_at) VALUES (?,?,?,?,'Default','{}',?,?,?,?,1,0,?,?)")
        .bind(crypto.randomUUID(), store.id, id, d.variant.sku, d.variant.pricePaise, d.variant.compareAtPaise, d.variant.taxBps, stock, now, now),
    ])
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "slug_taken", "That address (slug) or SKU is already used")
    throw e
  }
  await audit(c, "product.create", "product", id, { title: d.title })
  return c.json({ product: detail((await mustFind(c, id))!) }, 201)
})

/** Saving only ever writes the draft. Nothing changes on the storefront until Publish. */
adminCatalog.put("/products/:id", body(productDraftSchema), async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const d = c.req.valid("json")
  const bad = await validateDraft(c, d, p.id)
  if (bad) return bad
  await c.env.DB.prepare("UPDATE products SET draft = ?, updated_at = ? WHERE id = ? AND store_id = ? AND deleted_at IS NULL").bind(JSON.stringify(d), Date.now(), p.id, c.get("store").id).run()
  return c.json({ product: detail((await mustFind(c, p.id))!) })
})

adminCatalog.post("/products/:id/discard", async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  await c.env.DB.prepare("UPDATE products SET draft = NULL, updated_at = ? WHERE id = ? AND store_id = ?").bind(Date.now(), p.id, c.get("store").id).run()
  return c.json({ product: detail((await mustFind(c, p.id))!) })
})

adminCatalog.post("/products/:id/unpublish", async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  await c.env.DB.prepare("UPDATE products SET is_published = 0, updated_at = ? WHERE id = ? AND store_id = ?").bind(Date.now(), p.id, c.get("store").id).run()
  await audit(c, "product.unpublish", "product", p.id)
  revalidateStorefront(c)
  return c.json({ product: detail((await mustFind(c, p.id))!) })
})

/** Soft delete. The slug and SKU are renamed so they can be reused; past orders keep their snapshot. */
adminCatalog.delete("/products/:id", async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const now = Date.now()
  const tag = `-deleted-${p.id.slice(0, 8)}`
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE products SET deleted_at = ?1, is_published = 0, draft = NULL, slug = slug || ?2, updated_at = ?1 WHERE id = ?3 AND store_id = ?4").bind(now, tag, p.id, c.get("store").id),
    c.env.DB.prepare("UPDATE product_variants SET sku = sku || ?1, updated_at = ?2 WHERE product_id = ?3 AND store_id = ?4").bind(tag, now, p.id, c.get("store").id),
  ])
  await audit(c, "product.delete", "product", p.id, { title: p.title })
  revalidateStorefront(c)
  return c.json({ ok: true })
})

/** Stock is adjusted, never set: a stale absolute number would overwrite decrements from orders placed meanwhile. */
adminCatalog.post("/products/:id/stock", body(stockAdjustSchema), async (c) => {
  const p = await mustFind(c, c.req.param("id"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const { delta } = c.req.valid("json")
  try {
    await c.env.DB.prepare("UPDATE product_variants SET stock = stock + ?1, updated_at = ?2 WHERE id = ?3 AND store_id = ?4").bind(delta, Date.now(), p.variantId, c.get("store").id).run()
  } catch (e) {
    if (isCheckViolation(e)) return fail(c, 409, "below_zero", "Stock can't go below zero")
    throw e
  }
  await audit(c, "stock.adjust", "product", p.id, { delta })
  revalidateStorefront(c) // the "in stock" state is shown on the storefront
  return c.json({ product: detail((await mustFind(c, p.id))!) })
})

// ---- publish ----
async function doPublish(c: Parameters<typeof adminStore>[0], only: { products?: string[]; categories?: string[] } | null) {
  const result = await publishCatalog(c.env.DB, c.get("store").id, only)
  if (result.published.length) {
    await audit(c, "catalog.publish", "catalog", null, { published: result.published, skipped: result.skipped.length })
    revalidateStorefront(c)
  }
  return c.json(result)
}
adminCatalog.post("/products/:id/publish", async (c) => ((await mustFind(c, c.req.param("id"))) ? doPublish(c, { products: [c.req.param("id")] }) : fail(c, 404, "not_found", "Product not found")))
adminCatalog.post("/publish", (c) => doPublish(c, null))

/** What Publish-all would do: pending items with the fields that differ from live. */
adminCatalog.get("/pending", async (c) => {
  const store = c.get("store")
  const [products, cats] = await Promise.all([loadProducts(c.env.DB, store.id), loadCategories(c.env.DB, store.id)])
  const changed = (a: object, b: object) => Object.keys(a).filter((k) => JSON.stringify((a as Record<string, unknown>)[k]) !== JSON.stringify((b as Record<string, unknown>)[k]))
  const items = [
    ...cats.filter((k) => k.draftText !== null || !k.isPublished).map((k) => ({ kind: "category" as const, id: k.id, title: (categoryDraft(k) ?? categoryLive(k)).name, isNew: !k.isPublished, fields: categoryDraft(k) ? changed(categoryDraft(k)!, categoryLive(k)) : [] })),
    ...products.filter((p) => p.draftText !== null || !p.isPublished).map((p) => {
      const d = draftOf(p)
      const fields = d ? [...changed({ ...d, variant: undefined }, { ...liveOf(p), variant: undefined }).filter((f) => f !== "variant"), ...changed(d.variant, liveOf(p).variant).map((f) => (f === "pricePaise" ? "price" : f === "compareAtPaise" ? "compare-at price" : f === "taxBps" ? "tax rate" : f))] : []
      return { kind: "product" as const, id: p.id, title: effectiveOf(p).title, isNew: !p.isPublished, fields }
    }),
  ]
  const homeDraft = await c.env.DB.prepare("SELECT 1 AS x FROM home_config WHERE store_id = ? AND draft IS NOT NULL").bind(store.id).first()
  if (homeDraft) items.push({ kind: "home" as never, id: "home", title: "Homepage", isNew: false, fields: ["layout"] })
  return c.json({ items })
})

// ---- categories ----
const catRow = (k: Awaited<ReturnType<typeof loadCategories>>[number], count: Map<string, number>): AdminCategoryRow => {
  const e = categoryDraft(k) ?? categoryLive(k)
  return { id: k.id, status: !k.isPublished ? "unpublished" : k.draftText ? "changes" : "live", name: e.name, slug: e.slug, position: e.position, productCount: count.get(k.id) ?? 0, hasChanges: k.draftText !== null }
}
async function catList(c: Parameters<typeof adminStore>[0]) {
  const store = c.get("store")
  const [cats, products] = await Promise.all([loadCategories(c.env.DB, store.id), loadProducts(c.env.DB, store.id)])
  const count = new Map<string, number>()
  for (const p of products) { const k = effectiveOf(p).categoryId; if (k) count.set(k, (count.get(k) ?? 0) + 1) }
  return cats.map((k) => catRow(k, count)).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
}
adminCatalog.get("/categories", async (c) => c.json({ categories: await catList(c) }))

async function catSlugTaken(c: Parameters<typeof adminStore>[0], slug: string, selfId: string | null) {
  const cats = await loadCategories(c.env.DB, c.get("store").id)
  return cats.some((k) => k.id !== selfId && ((categoryDraft(k) ?? categoryLive(k)).slug === slug || k.slug === slug))
}

adminCatalog.post("/categories", body(categoryDraftSchema), async (c) => {
  const d = c.req.valid("json")
  if (await catSlugTaken(c, d.slug, null)) return fail(c, 409, "slug_taken", "Another category already uses this address (slug)")
  const id = crypto.randomUUID()
  const now = Date.now()
  await c.env.DB.prepare("INSERT INTO categories (id, store_id, slug, name, position, is_published, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?)").bind(id, c.get("store").id, d.slug, d.name, d.position, now, now).run()
  return c.json({ categories: await catList(c) }, 201)
})

adminCatalog.put("/categories/:id", body(categoryDraftSchema), async (c) => {
  const k = (await loadCategories(c.env.DB, c.get("store").id)).find((x) => x.id === c.req.param("id"))
  if (!k) return fail(c, 404, "not_found", "Category not found")
  const d = c.req.valid("json")
  if (await catSlugTaken(c, d.slug, k.id)) return fail(c, 409, "slug_taken", "Another category already uses this address (slug)")
  await c.env.DB.prepare("UPDATE categories SET draft = ?, updated_at = ? WHERE id = ? AND store_id = ?").bind(JSON.stringify(d), Date.now(), k.id, c.get("store").id).run()
  return c.json({ categories: await catList(c) })
})

adminCatalog.post("/categories/:id/publish", async (c) => ((await loadCategories(c.env.DB, c.get("store").id)).some((x) => x.id === c.req.param("id")) ? doPublish(c, { categories: [c.req.param("id")] }) : fail(c, 404, "not_found", "Category not found")))

adminCatalog.delete("/categories/:id", async (c) => {
  const k = (await loadCategories(c.env.DB, c.get("store").id)).find((x) => x.id === c.req.param("id"))
  if (!k) return fail(c, 404, "not_found", "Category not found")
  await c.env.DB.prepare("DELETE FROM categories WHERE id = ? AND store_id = ?").bind(k.id, c.get("store").id).run() // products fall back to "no category"
  revalidateStorefront(c)
  return c.json({ categories: await catList(c) })
})

