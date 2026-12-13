import { Hono } from "hono"
import { createVariantSchema, variantSchema, type AdminVariantDto } from "@ecom/shared"
import { adminStore, requireStaff } from "../auth/middleware"
import { isUniqueViolation } from "../db"
import type { AppEnv } from "../env"
import { requireFlag } from "../lib/flags"
import { body, fail } from "../lib/http"
import { audit, revalidateStorefront } from "../lib/revalidate"

/**
 * Extra variants (size/colour...). Unlike product details they have no draft: a variant is live the moment it exists,
 * so new ones start with stock 0 (shown as sold out) until the admin adds stock.
 */
export const adminVariants = new Hono<AppEnv>()
const gate = [requireStaff("admin", "superadmin"), adminStore, requireFlag("product_variants")] as const // per route: a wildcard here would also gate every admin route mounted after this router

type Row = { id: string; title: string; options: string; sku: string; price_paise: number; compare_at_paise: number | null; tax_bps: number; stock: number; low_stock_threshold: number; is_default: number }
const dto = (r: Row): AdminVariantDto => ({ id: r.id, title: r.title, options: JSON.parse(r.options || "{}"), sku: r.sku, pricePaise: r.price_paise, compareAtPaise: r.compare_at_paise, taxBps: r.tax_bps, stock: r.stock, lowStockThreshold: r.low_stock_threshold, isDefault: r.is_default === 1 })
const ownProduct = (c: Parameters<typeof adminStore>[0], id: string) => c.env.DB.prepare("SELECT id FROM products WHERE id = ? AND store_id = ? AND deleted_at IS NULL").bind(id, c.get("store").id).first<{ id: string }>()
const list = async (c: Parameters<typeof adminStore>[0], productId: string) =>
  (await c.env.DB.prepare("SELECT * FROM product_variants WHERE product_id = ? AND store_id = ? ORDER BY is_default DESC, position, created_at").bind(productId, c.get("store").id).all<Row>()).results.map(dto)

adminVariants.get("/products/:id/variants", ...gate, async (c) => ((await ownProduct(c, c.req.param("id"))) ? c.json({ variants: await list(c, c.req.param("id")) }) : fail(c, 404, "not_found", "Product not found")))

adminVariants.post("/products/:id/variants", ...gate, body(createVariantSchema), async (c) => {
  if (!(await ownProduct(c, c.req.param("id")))) return fail(c, 404, "not_found", "Product not found")
  const d = c.req.valid("json")
  const now = Date.now()
  const count = await c.env.DB.prepare("SELECT COUNT(*) n FROM product_variants WHERE product_id = ?").bind(c.req.param("id")).first<{ n: number }>()
  if ((count?.n ?? 0) >= 30) return fail(c, 409, "limit", "A product can have up to 30 variants")
  try {
    await c.env.DB.prepare("INSERT INTO product_variants (id, store_id, product_id, sku, title, options, price_paise, compare_at_paise, tax_bps, stock, low_stock_threshold, is_default, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)")
      .bind(crypto.randomUUID(), c.get("store").id, c.req.param("id"), d.sku, d.title, JSON.stringify(d.options), d.pricePaise, d.compareAtPaise, d.taxBps, d.stock, d.lowStockThreshold, (count?.n ?? 0), now, now).run()
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "sku_taken", "Another variant already uses this SKU")
    throw e
  }
  await audit(c, "variant.create", "product", c.req.param("id"), { sku: d.sku })
  revalidateStorefront(c)
  return c.json({ variants: await list(c, c.req.param("id")) }, 201)
})

adminVariants.put("/variants/:id", ...gate, body(variantSchema), async (c) => {
  const v = await c.env.DB.prepare("SELECT product_id, is_default FROM product_variants WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ product_id: string; is_default: number }>()
  if (!v) return fail(c, 404, "not_found", "Variant not found")
  if (v.is_default) return fail(c, 400, "default_variant", "The main variant is edited on the product page")
  const d = c.req.valid("json")
  try {
    await c.env.DB.prepare("UPDATE product_variants SET sku = ?, title = ?, options = ?, price_paise = ?, compare_at_paise = ?, tax_bps = ?, low_stock_threshold = ?, updated_at = ? WHERE id = ? AND store_id = ?")
      .bind(d.sku, d.title, JSON.stringify(d.options), d.pricePaise, d.compareAtPaise, d.taxBps, d.lowStockThreshold, Date.now(), c.req.param("id"), c.get("store").id).run()
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "sku_taken", "Another variant already uses this SKU")
    throw e
  }
  revalidateStorefront(c)
  return c.json({ variants: await list(c, v.product_id) })
})

adminVariants.post("/variants/:id/stock", ...gate, async (c) => {
  const delta = Number(((await c.req.json().catch(() => ({}))) as { delta?: unknown }).delta)
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) return fail(c, 400, "invalid_input", "Enter a non-zero whole number")
  const v = await c.env.DB.prepare("SELECT product_id FROM product_variants WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ product_id: string }>()
  if (!v) return fail(c, 404, "not_found", "Variant not found")
  try {
    await c.env.DB.prepare("UPDATE product_variants SET stock = stock + ?, updated_at = ? WHERE id = ? AND store_id = ?").bind(delta, Date.now(), c.req.param("id"), c.get("store").id).run()
  } catch { return fail(c, 409, "below_zero", "Stock can't go below zero") }
  revalidateStorefront(c)
  return c.json({ variants: await list(c, v.product_id) })
})

adminVariants.delete("/variants/:id", ...gate, async (c) => {
  const v = await c.env.DB.prepare("SELECT product_id, is_default FROM product_variants WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ product_id: string; is_default: number }>()
  if (!v) return fail(c, 404, "not_found", "Variant not found")
  if (v.is_default) return fail(c, 400, "default_variant", "The main variant can't be removed")
  const open = await c.env.DB.prepare("SELECT 1 AS x FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.variant_id = ? AND o.status = 'pending' LIMIT 1").bind(c.req.param("id")).first()
  if (open) return fail(c, 409, "in_checkout", "Someone is checking out with this variant right now. Try again in a few minutes.")
  await c.env.DB.prepare("DELETE FROM product_variants WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).run() // past orders keep their snapshot; carts drop the line
  await audit(c, "variant.delete", "product", v.product_id)
  revalidateStorefront(c)
  return c.json({ variants: await list(c, v.product_id) })
})
