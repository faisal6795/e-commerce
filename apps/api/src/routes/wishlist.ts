import { Hono } from "hono"
import type { ProductCardDto } from "@ecom/shared"
import { requireCustomer, withStore } from "../auth/middleware"
import type { AppEnv } from "../env"
import { requireFlag } from "../lib/flags"
import { fail } from "../lib/http"

export const wishlist = new Hono<AppEnv>()
wishlist.use("*", withStore, requireFlag("wishlist"), requireCustomer)

wishlist.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.slug, p.title, p.image_keys, ca.name AS category_name, ca.slug AS category_slug,
       (SELECT price_paise FROM product_variants v WHERE v.product_id = p.id AND v.is_default = 1) AS price,
       (SELECT compare_at_paise FROM product_variants v WHERE v.product_id = p.id AND v.is_default = 1) AS compare_at,
       (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id) AS stock
     FROM wishlist_items w JOIN products p ON p.id = w.product_id LEFT JOIN categories ca ON ca.id = p.category_id AND ca.is_published = 1
     WHERE w.customer_id = ? AND w.store_id = ? AND p.is_published = 1 AND p.deleted_at IS NULL ORDER BY w.created_at DESC LIMIT 100`,
  ).bind(c.get("customer").id, c.get("store").id).all<{ id: string; slug: string; title: string; image_keys: string; category_name: string | null; category_slug: string | null; price: number; compare_at: number | null; stock: number }>()
  const items: ProductCardDto[] = results.map((r) => ({ id: r.id, slug: r.slug, title: r.title, categoryName: r.category_name, categorySlug: r.category_slug, image: (JSON.parse(r.image_keys) as string[])[0] ?? null, pricePaise: r.price, compareAtPaise: r.compare_at, inStock: r.stock > 0 }))
  return c.json({ items })
})

/** Which of these (slug) is saved? Lets a product page show the heart state. */
wishlist.get("/has/:slug", async (c) => {
  const r = await c.env.DB.prepare("SELECT 1 AS x FROM wishlist_items w JOIN products p ON p.id = w.product_id WHERE w.customer_id = ? AND w.store_id = ? AND p.slug = ?").bind(c.get("customer").id, c.get("store").id, c.req.param("slug")).first()
  return c.json({ saved: !!r })
})

wishlist.put("/:slug", async (c) => {
  const p = await c.env.DB.prepare("SELECT id FROM products WHERE store_id = ? AND slug = ? AND is_published = 1 AND deleted_at IS NULL").bind(c.get("store").id, c.req.param("slug")).first<{ id: string }>()
  if (!p) return fail(c, 404, "not_found", "Product not found")
  await c.env.DB.prepare("INSERT OR IGNORE INTO wishlist_items (customer_id, product_id, store_id, created_at) VALUES (?,?,?,?)").bind(c.get("customer").id, p.id, c.get("store").id, Date.now()).run()
  return c.json({ saved: true })
})

wishlist.delete("/:slug", async (c) => {
  await c.env.DB.prepare("DELETE FROM wishlist_items WHERE customer_id = ? AND store_id = ? AND product_id = (SELECT id FROM products WHERE store_id = ? AND slug = ?)").bind(c.get("customer").id, c.get("store").id, c.get("store").id, c.req.param("slug")).run()
  return c.json({ saved: false })
})
