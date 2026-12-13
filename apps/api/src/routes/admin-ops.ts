import { Hono } from "hono"
import { z } from "zod"
import { MAX_UPLOAD_BYTES, sniffImage } from "../lib/images"
import { adminStore, requireStaff } from "../auth/middleware"
import type { AppEnv } from "../env"
import { fail } from "../lib/http"
import { limit } from "../lib/rate-limit"
import { loadFlags } from "../lib/flags"
import { loadCategories, loadProducts } from "../lib/publish"
import { audit } from "../lib/revalidate"
import { transitionOrder } from "../lib/order-admin"
import { emails, sendEmail } from "../lib/email"

export const adminOps = new Hono<AppEnv>()
adminOps.use("*", requireStaff("admin", "superadmin"), adminStore)

// ---- uploads ----
adminOps.post("/uploads", async (c) => {
  const limited = await limit(c, `upload:${c.get("staff").id}`, 120, 3600_000)
  if (limited) return limited
  const declared = Number(c.req.header("content-length") ?? 0)
  if (declared > MAX_UPLOAD_BYTES + 4096) return fail(c, 400, "too_large", "Images can be up to 5 MB")
  let file: unknown
  try { file = (await c.req.formData()).get("file") } catch { return fail(c, 400, "invalid_input", "Choose an image to upload") }
  if (!(file instanceof File)) return fail(c, 400, "invalid_input", "Choose an image to upload")
  if (file.size > MAX_UPLOAD_BYTES) return fail(c, 400, "too_large", "Images can be up to 5 MB")
  const bytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniffImage(bytes)
  if (!kind) return fail(c, 400, "unsupported_type", "Only JPEG, PNG, WebP or AVIF images are allowed")
  const key = `${c.get("store").id}/${crypto.randomUUID()}.${kind.ext}` // random key: never overwrites (the media route caches for a year)
  await c.env.IMAGES.put(key, bytes, { httpMetadata: { contentType: kind.type } })
  return c.json({ key, url: `/api/media/${key}` }, 201)
})

// ---- orders ----
const PAID_STATES = ["paid", "processing", "shipped", "delivered", "refunded"]
adminOps.get("/orders", async (c) => {
  const store = c.get("store")
  const filter = c.req.query("filter") ?? "active"
  const q = c.req.query("q")?.trim()
  const where: string[] = ["o.store_id = ?1"]
  const binds: unknown[] = [store.id]
  if (filter === "refund") where.push("o.status = 'cancelled' AND o.razorpay_payment_id IS NOT NULL")
  else if (filter === "toship") where.push("o.status IN ('paid','processing')")
  else if (filter === "all") where.push(`(o.status IN (${PAID_STATES.map((s) => `'${s}'`).join(",")}) OR (o.status = 'cancelled' AND o.razorpay_payment_id IS NOT NULL))`)
  else if (PAID_STATES.includes(filter)) { where.push("o.status = ?2"); binds.push(filter) }
  else where.push("o.status IN ('paid','processing','shipped','delivered')")
  if (q) { where.push(`(o.email LIKE ?${binds.length + 1} ESCAPE '\\' OR CAST(o.number AS TEXT) = ?${binds.length + 2})`); binds.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`, q.replace(/^#/, "")) }
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.number, o.email, o.status, o.total_paise, o.created_at, o.shipping_address,
            (SELECT COALESCE(SUM(quantity),0) FROM order_items i WHERE i.order_id = o.id) AS item_count
     FROM orders o WHERE ${where.join(" AND ")} ORDER BY o.created_at DESC LIMIT 100`,
  ).bind(...binds).all<{ id: string; number: number; email: string; status: string; total_paise: number; created_at: number; shipping_address: string; item_count: number }>()
  return c.json({ orders: results.map((r) => ({ id: r.id, number: r.number, email: r.email, status: r.status, totalPaise: r.total_paise, createdAt: r.created_at, itemCount: r.item_count, customerName: (JSON.parse(r.shipping_address) as { fullName: string }).fullName })) })
})

adminOps.get("/orders/:id", async (c) => {
  const o = await c.env.DB.prepare("SELECT * FROM orders WHERE id = ? AND store_id = ? AND status != 'pending'").bind(c.req.param("id"), c.get("store").id).first<Record<string, unknown>>()
  if (!o) return fail(c, 404, "not_found", "Order not found")
  const { results: items } = await c.env.DB.prepare("SELECT product_title, variant_title, sku, unit_price_paise, quantity FROM order_items WHERE order_id = ? ORDER BY id").bind(o.id).all()
  return c.json({
    order: {
      id: o.id, number: o.number, email: o.email, status: o.status, subtotalPaise: o.subtotal_paise, discountPaise: o.discount_paise, shippingPaise: o.shipping_paise, taxPaise: o.tax_paise, totalPaise: o.total_paise,
      trackingNumber: o.tracking_number, paymentId: o.razorpay_payment_id, createdAt: o.created_at, paidAt: o.paid_at, shippingAddress: JSON.parse(o.shipping_address as string),
      needsRefund: o.status === "cancelled" && !!o.razorpay_payment_id,
      items: items.map((i) => ({ title: i.product_title, variantTitle: i.variant_title, sku: i.sku, unitPricePaise: i.unit_price_paise, quantity: i.quantity })),
    },
  })
})

const statusSchema = z.object({ status: z.enum(["processing", "shipped", "delivered", "cancelled", "refunded"]), trackingNumber: z.string().trim().max(60).optional() })
adminOps.post("/orders/:id/status", async (c) => {
  const parsed = statusSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return fail(c, 400, "invalid_input", "Invalid status")
  const r = await transitionOrder(c.env.DB, c.get("store").id, c.req.param("id"), parsed.data.status, parsed.data.trackingNumber)
  if (r.error) return fail(c, r.error.status, r.error.code, r.error.message)
  await audit(c, "order.status", "order", c.req.param("id"), { to: parsed.data.status })
  if ((r.status === "shipped" || r.status === "delivered") && (await loadFlags(c.env.DB, c.get("store").id)).order_status_emails) {
    const o = await c.env.DB.prepare("SELECT number, email, tracking_number FROM orders WHERE id = ?").bind(c.req.param("id")).first<{ number: number; email: string; tracking_number: string | null }>()
    if (o) await sendEmail(c.env, { to: o.email, ...(r.status === "shipped" ? emails.orderShipped(c.get("store").name, o.number, o.tracking_number ?? "") : emails.orderDelivered(c.get("store").name, o.number)) })
  }
  return c.json({ status: r.status })
})

// ---- store settings (apply immediately; not part of Publish) ----
const settingsSchema = z.object({
  name: z.string().trim().min(2).max(80),
  supportEmail: z.union([z.string().trim().toLowerCase().email().max(254), z.literal("")]),
  gstin: z.union([z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/, "Enter a valid 15-character GSTIN"), z.literal("")]),
  flatShippingPaise: z.number().int().min(0).max(10_000_000),
  freeShippingOverPaise: z.number().int().min(0).max(100_000_000).nullable(),
  defaultTaxBps: z.number().int().min(0).max(2800),
})
const settingsView = (s: Record<string, unknown>) => ({ name: s.name, supportEmail: s.support_email ?? "", gstin: s.gstin ?? "", flatShippingPaise: s.flat_shipping_paise, freeShippingOverPaise: s.free_shipping_over_paise ?? null, defaultTaxBps: s.default_tax_bps })

adminOps.get("/settings", async (c) => {
  const s = await c.env.DB.prepare("SELECT * FROM stores WHERE id = ?").bind(c.get("store").id).first<Record<string, unknown>>()
  const flags = await loadFlags(c.env.DB, c.get("store").id)
  return c.json({ settings: settingsView(s!), canEditFreeShipping: flags.advanced_shipping_tax })
})
adminOps.put("/settings", async (c) => {
  const p = settingsSchema.safeParse(await c.req.json().catch(() => null))
  if (!p.success) return c.json({ error: { code: "invalid_input", message: "Please check the highlighted fields", issues: p.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } }, 400)
  const d = p.data
  const store = c.get("store")
  const flags = await loadFlags(c.env.DB, store.id)
  // The threshold is part of the advanced shipping feature: without it, keep whatever is stored.
  const freeOver = flags.advanced_shipping_tax ? d.freeShippingOverPaise : store.freeShippingOverPaise
  await c.env.DB.prepare("UPDATE stores SET name = ?, support_email = ?, gstin = ?, flat_shipping_paise = ?, free_shipping_over_paise = ?, default_tax_bps = ?, updated_at = ? WHERE id = ?")
    .bind(d.name, d.supportEmail || null, d.gstin || null, d.flatShippingPaise, freeOver, d.defaultTaxBps, Date.now(), store.id).run()
  await audit(c, "settings.update", "store", store.id)
  const s = await c.env.DB.prepare("SELECT * FROM stores WHERE id = ?").bind(store.id).first<Record<string, unknown>>()
  return c.json({ settings: settingsView(s!), canEditFreeShipping: flags.advanced_shipping_tax })
})

// ---- home: work waiting for the admin ----
adminOps.get("/summary", async (c) => {
  const store = c.get("store")
  const [counts, products, cats] = await Promise.all([
    c.env.DB.prepare("SELECT SUM(status IN ('paid','processing')) AS to_ship, SUM(status = 'cancelled' AND razorpay_payment_id IS NOT NULL) AS refunds FROM orders WHERE store_id = ?").bind(store.id).first<{ to_ship: number | null; refunds: number | null }>(),
    loadProducts(c.env.DB, store.id),
    loadCategories(c.env.DB, store.id),
  ])
  const pendingPublish = products.filter((p) => p.draftText !== null || !p.isPublished).length + cats.filter((k) => k.draftText !== null || !k.isPublished).length
  const outOfStock = products.filter((p) => p.isPublished && p.stock <= 0).length
  return c.json({ toShip: counts?.to_ship ?? 0, refundsNeeded: counts?.refunds ?? 0, pendingPublish, outOfStock, storeName: store.name })
})
