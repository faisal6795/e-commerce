import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import { DEFAULT_HOME, homeConfigSchema, PAGE_SIZE, SORTS, type CategoryDto, type PagedDto, type ProductCardDto, type ProductDetailDto, type VariantDto } from "@ecom/shared"
import { withStore } from "../auth/middleware"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { loadFlags } from "../lib/flags"
import { fail } from "../lib/http"

const { products: P, categories: C, productVariants: V } = schema

export const catalog = new Hono<AppEnv>()
catalog.use("*", withStore)

// Scalar subqueries over the default variant. `products` is referenced by column, so they work inside any product query.
const price = sql<number>`(select v.price_paise from product_variants v where v.product_id = ${P.id} and v.is_default = 1)`
const compareAt = sql<number | null>`(select v.compare_at_paise from product_variants v where v.product_id = ${P.id} and v.is_default = 1)`
const stockTotal = sql<number>`(select coalesce(sum(v.stock), 0) from product_variants v where v.product_id = ${P.id})`

/** Live (published, not deleted) products of one store. */
const live = (storeId: string) => and(eq(P.storeId, storeId), eq(P.isPublished, true), isNull(P.deletedAt))

const cardColumns = {
  id: P.id,
  slug: P.slug,
  title: P.title,
  categoryName: C.name,
  categorySlug: C.slug,
  imageKeys: P.imageKeys,
  pricePaise: price,
  compareAtPaise: compareAt,
  stock: stockTotal,
}
type CardRow = { id: string; slug: string; title: string; categoryName: string | null; categorySlug: string | null; imageKeys: string[]; pricePaise: number; compareAtPaise: number | null; stock: number }
const toCard = (r: CardRow): ProductCardDto => ({
  id: r.id, slug: r.slug, title: r.title, categoryName: r.categoryName, categorySlug: r.categorySlug,
  image: r.imageKeys[0] ?? null, pricePaise: r.pricePaise, compareAtPaise: r.compareAtPaise, inStock: r.stock > 0,
})

const cards = (d1: D1Database, where: SQL | undefined, order: SQL[], limit: number, offset = 0) =>
  getDb(d1).select(cardColumns).from(P).leftJoin(C, and(eq(C.id, P.categoryId), eq(C.isPublished, true))).where(where).orderBy(...order).limit(limit).offset(offset)

// Raw `categories.id`: Drizzle omits the table prefix in single-table selects, which would bind to p.id inside the subquery.
const categoryCount = sql<number>`(select count(*) from products p where p.category_id = categories.id and p.is_published = 1 and p.deleted_at is null)`
async function listCategories(d1: D1Database, storeId: string): Promise<CategoryDto[]> {
  const rows = await getDb(d1)
    .select({ id: C.id, slug: C.slug, name: C.name, imageKey: C.imageKey, productCount: categoryCount })
    .from(C)
    .where(and(eq(C.storeId, storeId), eq(C.isPublished, true)))
    .orderBy(asc(C.position), asc(C.name))
  return rows.filter((r) => r.productCount > 0)
}

catalog.get("/categories", async (c) => c.json({ categories: await listCategories(c.env.DB, c.get("store").id) }))

catalog.get("/home", async (c) => {
  const store = c.get("store")
  const [categories, featured, newest] = await Promise.all([
    listCategories(c.env.DB, store.id),
    cards(c.env.DB, and(live(store.id), eq(P.isFeatured, true)), [desc(P.publishedAt), asc(P.id)], 8),
    cards(c.env.DB, live(store.id), [desc(P.publishedAt), asc(P.id)], 8),
  ])
  let layout = DEFAULT_HOME(store.name)
  if ((await loadFlags(c.env.DB, store.id)).homepage_builder) {
    const row = await c.env.DB.prepare("SELECT live FROM home_config WHERE store_id = ?").bind(store.id).first<{ live: string | null }>()
    const p = row?.live ? homeConfigSchema.safeParse(JSON.parse(row.live)) : null
    if (p?.success) layout = p.data
  }
  return c.json({ categories, featured: featured.map(toCard), newest: newest.map(toCard), layout })
})

const listQuery = z.object({
  category: z.string().max(80).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(SORTS).default("newest"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  inStock: z.enum(["1"]).optional(),
})

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`)

catalog.get("/products", async (c) => {
  const parsed = listQuery.safeParse(c.req.query())
  if (!parsed.success) return fail(c, 400, "invalid_input", "Invalid filters")
  const { category, q, sort, page, inStock } = parsed.data
  const store = c.get("store")

  const conds: (SQL | undefined)[] = [live(store.id)]
  if (category) conds.push(eq(C.slug, category), eq(C.isPublished, true))
  if (q) {
    const like = `%${escapeLike(q)}%`
    conds.push(sql`(${P.title} like ${like} escape '\\' or ${P.description} like ${like} escape '\\')`)
  }
  if (inStock) conds.push(sql`${stockTotal} > 0`)
  const where = and(...conds)

  const order = { newest: [desc(P.publishedAt), asc(P.id)], price_asc: [asc(price), asc(P.id)], price_desc: [desc(price), asc(P.id)], name: [asc(P.title), asc(P.id)] }[sort]
  const [{ total }] = await getDb(c.env.DB).select({ total: sql<number>`count(*)` }).from(P).leftJoin(C, and(eq(C.id, P.categoryId), eq(C.isPublished, true))).where(where)
  const rows = await cards(c.env.DB, where, order, PAGE_SIZE, (page - 1) * PAGE_SIZE)
  const body: PagedDto<ProductCardDto> = { items: rows.map(toCard), total, page, pageSize: PAGE_SIZE, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) }
  return c.json(body)
})

catalog.get("/products/:slug", async (c) => {
  const store = c.get("store")
  const db = getDb(c.env.DB)
  const [row] = await db
    .select({ ...cardColumns, description: P.description, categoryId: P.categoryId })
    .from(P)
    .leftJoin(C, and(eq(C.id, P.categoryId), eq(C.isPublished, true)))
    .where(and(live(store.id), eq(P.slug, c.req.param("slug"))))
    .limit(1)
  if (!row) return fail(c, 404, "not_found", "Product not found")

  const [flags, variantRows, related] = await Promise.all([
    loadFlags(c.env.DB, store.id),
    db.select().from(V).where(eq(V.productId, row.id)).orderBy(desc(V.isDefault), asc(V.position)),
    row.categoryId ? cards(c.env.DB, and(live(store.id), eq(P.categoryId, row.categoryId), ne(P.id, row.id)), [desc(P.publishedAt), asc(P.id)], 4) : Promise.resolve([]),
  ])
  const lowOf = (v: { stock: number; lowStockThreshold: number }) => (v.stock > 0 && v.stock <= v.lowStockThreshold ? v.stock : null)
  const shown = flags.product_variants ? variantRows : variantRows.slice(0, 1)
  const variants: VariantDto[] = shown.map((v) => ({
    id: v.id, title: v.title, options: v.options, pricePaise: v.pricePaise, compareAtPaise: v.compareAtPaise,
    inStock: v.stock > 0, lowStock: lowOf(v), isDefault: v.isDefault,
  }))
  const body: ProductDetailDto = {
    ...toCard(row),
    description: row.description,
    images: row.imageKeys,
    lowStock: variants[0]?.lowStock ?? null,
    variants,
    related: related.map(toCard),
  }
  return c.json({ product: body })
})
