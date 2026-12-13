import { productDraftSchema, categoryDraftSchema, type CategoryDraft, type ProductDraft, type ProductStatus, type PublishResult } from "@ecom/shared"

/**
 * Draft/publish model (one code path for every state):
 * - Live columns are what the storefront reads. `draft` holds the FULL set of pending edits, or NULL.
 * - New items are inserted with their initial values live but is_published = 0, draft NULL.
 * - Publish applies the draft in SQL (no read/modify/write gap) and is guarded by `draft IS <text we validated>`,
 *   so an edit made while publishing is left as a new draft instead of being lost.
 * - Stock is never drafted: it changes with orders and is only adjusted incrementally.
 */
export type ProductRec = {
  id: string; slug: string; title: string; description: string; categoryId: string | null; imageKeys: string[]; isPublished: boolean
  isFeatured: boolean; draftText: string | null; publishedAt: number | null; updatedAt: number
  variantId: string; sku: string; pricePaise: number; compareAtPaise: number | null; taxBps: number; stock: number; reserved: number
}

type Row = Record<string, unknown>
export async function loadProducts(d1: D1Database, storeId: string): Promise<ProductRec[]> {
  const { results } = await d1
    .prepare(
      `SELECT p.id, p.slug, p.title, p.description, p.category_id, p.image_keys, p.is_published, p.is_featured, p.draft, p.published_at, p.updated_at,
              v.id AS vid, v.sku, v.price_paise, v.compare_at_paise, v.tax_bps, v.stock,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.variant_id = v.id AND o.status = 'pending'), 0) AS reserved
       FROM products p JOIN product_variants v ON v.product_id = p.id AND v.is_default = 1
       WHERE p.store_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC`,
    )
    .bind(storeId)
    .all<Row>()
  return results.map((r) => ({
    id: r.id as string, slug: r.slug as string, title: r.title as string, description: r.description as string, categoryId: (r.category_id as string) ?? null,
    imageKeys: JSON.parse((r.image_keys as string) || "[]"), isPublished: r.is_published === 1, isFeatured: r.is_featured === 1,
    draftText: (r.draft as string) ?? null, publishedAt: (r.published_at as number) ?? null, updatedAt: r.updated_at as number,
    variantId: r.vid as string, sku: r.sku as string, pricePaise: r.price_paise as number, compareAtPaise: (r.compare_at_paise as number) ?? null,
    taxBps: r.tax_bps as number, stock: r.stock as number, reserved: r.reserved as number,
  }))
}

export const liveOf = (p: ProductRec): ProductDraft => ({
  title: p.title, slug: p.slug, description: p.description, categoryId: p.categoryId, imageKeys: p.imageKeys, isFeatured: p.isFeatured,
  variant: { sku: p.sku, pricePaise: p.pricePaise, compareAtPaise: p.compareAtPaise, taxBps: p.taxBps },
})
export function draftOf(p: ProductRec): ProductDraft | null {
  if (p.draftText === null) return null
  const r = productDraftSchema.safeParse(JSON.parse(p.draftText))
  return r.success ? r.data : null
}
export const effectiveOf = (p: ProductRec) => draftOf(p) ?? liveOf(p)
export const statusOf = (p: ProductRec): ProductStatus => (p.isPublished ? (p.draftText !== null ? "changes" : "live") : p.publishedAt ? "offline" : "unpublished")

/** Ids whose key appears more than once. */
export function duplicates(entries: { id: string; key: string }[]) {
  const seen = new Map<string, string[]>()
  for (const e of entries) seen.set(e.key, [...(seen.get(e.key) ?? []), e.id])
  return new Set([...seen.values()].filter((ids) => ids.length > 1).flat())
}

export type Applied = { id: string; draftText: string | null }

const CASE = (col: string, path: string) => `${col} = CASE WHEN draft IS NULL THEN ${col} ELSE json_extract(draft, '${path}') END`
/** Variant first (it reads the product's draft), then the product (which clears it). Both guarded on the exact draft text. */
export const publishProductStatements = (d1: D1Database, storeId: string, a: Applied, now: number) => [
  d1
    .prepare(
      `UPDATE product_variants SET
         sku = (SELECT json_extract(draft, '$.variant.sku') FROM products WHERE id = ?1),
         price_paise = (SELECT json_extract(draft, '$.variant.pricePaise') FROM products WHERE id = ?1),
         compare_at_paise = (SELECT json_extract(draft, '$.variant.compareAtPaise') FROM products WHERE id = ?1),
         tax_bps = (SELECT json_extract(draft, '$.variant.taxBps') FROM products WHERE id = ?1), updated_at = ?3
       WHERE product_id = ?1 AND is_default = 1 AND store_id = ?4 AND ?2 IS NOT NULL AND (SELECT draft FROM products WHERE id = ?1) IS ?2`,
    )
    .bind(a.id, a.draftText, now, storeId),
  d1
    .prepare(
      `UPDATE products SET ${CASE("title", "$.title")}, ${CASE("slug", "$.slug")}, ${CASE("description", "$.description")}, ${CASE("category_id", "$.categoryId")},
         ${CASE("image_keys", "$.imageKeys")}, ${CASE("is_featured", "$.isFeatured")},
         is_published = 1, published_at = COALESCE(published_at, ?3), draft = NULL, updated_at = ?3
       WHERE id = ?1 AND store_id = ?4 AND deleted_at IS NULL AND draft IS ?2`,
    )
    .bind(a.id, a.draftText, now, storeId),
]

export const publishCategoryStatement = (d1: D1Database, storeId: string, a: Applied, now: number) =>
  d1
    .prepare(
      `UPDATE categories SET ${CASE("name", "$.name")}, ${CASE("slug", "$.slug")}, ${CASE("position", "$.position")},
         is_published = 1, published_at = COALESCE(published_at, ?3), draft = NULL, updated_at = ?3
       WHERE id = ?1 AND store_id = ?4 AND draft IS ?2`,
    )
    .bind(a.id, a.draftText, now, storeId)

export type CategoryRec = { id: string; slug: string; name: string; position: number; isPublished: boolean; draftText: string | null; publishedAt: number | null }
export async function loadCategories(d1: D1Database, storeId: string): Promise<CategoryRec[]> {
  const { results } = await d1.prepare("SELECT id, slug, name, position, is_published, draft, published_at FROM categories WHERE store_id = ? ORDER BY position, name").bind(storeId).all<Row>()
  return results.map((r) => ({ id: r.id as string, slug: r.slug as string, name: r.name as string, position: r.position as number, isPublished: r.is_published === 1, draftText: (r.draft as string) ?? null, publishedAt: (r.published_at as number) ?? null }))
}
export const categoryLive = (c: CategoryRec): CategoryDraft => ({ name: c.name, slug: c.slug, position: c.position })
export function categoryDraft(c: CategoryRec): CategoryDraft | null {
  if (c.draftText === null) return null
  const r = categoryDraftSchema.safeParse(JSON.parse(c.draftText))
  return r.success ? r.data : null
}

/**
 * Publishes the given products (or everything pending). Conflicts and stale references are decided up front and
 * reported per item, so one bad row never blocks the rest. Writes go in chunked batches (few D1 calls).
 */
export async function publishCatalog(d1: D1Database, storeId: string, only: { products?: string[]; categories?: string[] } | null): Promise<PublishResult> {
  const result: PublishResult = { published: [], skipped: [] }
  const now = Date.now()
  const [products, categories] = await Promise.all([loadProducts(d1, storeId), loadCategories(d1, storeId)])
  const catIds = new Set(categories.map((c) => c.id))

  // ---- categories first (products may point at a newly published category) ----
  const catPending = categories.filter((c) => (only === null || only.categories?.includes(c.id)) && (c.draftText !== null || !c.isPublished))
  const catPost = categories.map((c) => ({ id: c.id, key: catPending.includes(c) ? (categoryDraft(c) ?? categoryLive(c)).slug : c.slug }))
  const catDup = duplicates(catPost)
  const catOk: CategoryRec[] = []
  for (const c of catPending) {
    if (c.draftText !== null && !categoryDraft(c)) result.skipped.push({ id: c.id, title: c.name, reason: "Its pending changes are invalid. Edit and save it again." })
    else if (catDup.has(c.id)) result.skipped.push({ id: c.id, title: c.name, reason: "Another category already uses this address (slug)." })
    else catOk.push(c)
  }

  // ---- products ----
  const pending = products.filter((p) => (only === null || only.products?.includes(p.id)) && (p.draftText !== null || !p.isPublished))
  const post = (key: (e: ProductDraft) => string, live: (p: ProductRec) => string) => products.map((p) => ({ id: p.id, key: pending.includes(p) ? key(effectiveOf(p)) : live(p) }))
  const slugDup = duplicates(post((e) => e.slug, (p) => p.slug))
  const skuDup = duplicates(post((e) => e.variant.sku, (p) => p.sku))
  const okProducts: ProductRec[] = []
  for (const p of pending) {
    const e = effectiveOf(p)
    const skip = (reason: string) => result.skipped.push({ id: p.id, title: p.title, reason })
    if (p.draftText !== null && !draftOf(p)) skip("Its pending changes are invalid. Edit and save it again.")
    else if (slugDup.has(p.id)) skip("Another product already uses this address (slug).")
    else if (skuDup.has(p.id)) skip("Another product already uses this SKU.")
    else if (e.categoryId && !catIds.has(e.categoryId)) skip("Its category no longer exists. Choose another category.")
    else okProducts.push(p)
  }

  // Homepage layout (only has a draft when the homepage_builder feature is used)
  const home = (only === null) ? await d1.prepare("SELECT draft FROM home_config WHERE store_id = ? AND draft IS NOT NULL").bind(storeId).first<{ draft: string }>() : null
  const stmts: { id: string; kind: "category" | "product" | "home"; run: D1PreparedStatement[] }[] = [
    ...(home ? [{ id: "home", kind: "home" as const, run: [d1.prepare("UPDATE home_config SET live = draft, draft = NULL, updated_at = ?2 WHERE store_id = ?1 AND draft = ?3").bind(storeId, now, home.draft)] }] : []),
    ...catOk.map((c) => ({ id: c.id, kind: "category" as const, run: [publishCategoryStatement(d1, storeId, { id: c.id, draftText: c.draftText }, now)] })),
    ...okProducts.map((p) => ({ id: p.id, kind: "product" as const, run: publishProductStatements(d1, storeId, { id: p.id, draftText: p.draftText }, now) })),
  ]
  const titleOf = new Map<string, string>([["home", "Homepage"], ...categories.map((c) => [c.id, c.name] as const), ...products.map((p) => [p.id, p.title] as const)])
  for (let i = 0; i < stmts.length; i += 20) {
    const chunk = stmts.slice(i, i + 20)
    const out = await d1.batch(chunk.flatMap((s) => s.run))
    let k = 0
    for (const s of chunk) {
      const changes = out[k + s.run.length - 1].meta.changes // the row-defining statement is the last one
      k += s.run.length
      if (changes === 1) result.published.push(s.id)
      else result.skipped.push({ id: s.id, title: titleOf.get(s.id) ?? s.id, reason: "It was edited while publishing. Review the new changes and publish again." })
    }
  }
  return result
}
