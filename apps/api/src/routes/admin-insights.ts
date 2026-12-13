import { Hono } from "hono"
import { DEFAULT_HOME, homeConfigSchema, type HomeConfig } from "@ecom/shared"
import { adminStore, requireStaff } from "../auth/middleware"
import type { AppEnv } from "../env"
import { requireFlag } from "../lib/flags"
import { body, fail } from "../lib/http"
import { audit, revalidateStorefront } from "../lib/revalidate"

export const adminInsights = new Hono<AppEnv>()
adminInsights.use("*", requireStaff("admin", "superadmin"), adminStore)

const PAID = "('paid','processing','shipped','delivered')"
const DAY = 86_400_000

// ---- sales dashboard ----
adminInsights.get("/dashboard", requireFlag("sales_dashboard"), async (c) => {
  const store = c.get("store")
  const days = Math.min(Math.max(Number.parseInt(c.req.query("days") ?? "30", 10) || 30, 1), 365)
  const since = Date.now() - days * DAY
  const [tot, daily, top, byStatus] = await Promise.all([
    c.env.DB.prepare(`SELECT COALESCE(SUM(total_paise),0) revenue, COUNT(*) orders, COALESCE(SUM(discount_paise),0) discounts FROM orders WHERE store_id = ? AND status IN ${PAID} AND created_at >= ?`).bind(store.id, since).first<{ revenue: number; orders: number; discounts: number }>(),
    c.env.DB.prepare(`SELECT strftime('%Y-%m-%d', created_at/1000, 'unixepoch', '+5 hours', '+30 minutes') day, SUM(total_paise) revenue, COUNT(*) orders FROM orders WHERE store_id = ? AND status IN ${PAID} AND created_at >= ? GROUP BY day ORDER BY day`).bind(store.id, since).all<{ day: string; revenue: number; orders: number }>(),
    c.env.DB.prepare(`SELECT i.product_title title, SUM(i.quantity) units, SUM(i.quantity * i.unit_price_paise) revenue FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.store_id = ? AND o.status IN ${PAID} AND o.created_at >= ? GROUP BY i.product_title ORDER BY units DESC LIMIT 5`).bind(store.id, since).all<{ title: string; units: number; revenue: number }>(),
    c.env.DB.prepare("SELECT status, COUNT(*) n FROM orders WHERE store_id = ? AND status != 'pending' GROUP BY status").bind(store.id).all<{ status: string; n: number }>(),
  ])
  return c.json({ days, revenuePaise: tot!.revenue, orders: tot!.orders, discountsPaise: tot!.discounts, averageOrderPaise: tot!.orders ? Math.round(tot!.revenue / tot!.orders) : 0, daily: daily.results, topProducts: top.results, byStatus: Object.fromEntries(byStatus.results.map((r) => [r.status, r.n])) })
})

// ---- customers ----
adminInsights.get("/customers", requireFlag("customer_management"), async (c) => {
  const q = c.req.query("q")?.trim()
  const like = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.created_at, u.email_verified_at,
       (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id AND o.status IN ${PAID}) orders,
       (SELECT COALESCE(SUM(total_paise),0) FROM orders o WHERE o.customer_id = u.id AND o.status IN ${PAID}) spent
     FROM customers u WHERE u.store_id = ?1 AND (?2 IS NULL OR u.name LIKE ?2 ESCAPE '\\' OR u.email LIKE ?2 ESCAPE '\\') ORDER BY u.created_at DESC LIMIT 100`,
  ).bind(c.get("store").id, like).all<{ id: string; name: string; email: string; created_at: number; email_verified_at: number | null; orders: number; spent: number }>()
  return c.json({ customers: results.map((r) => ({ id: r.id, name: r.name, email: r.email, joinedAt: r.created_at, verified: r.email_verified_at !== null, orders: r.orders, spentPaise: r.spent })) })
})

adminInsights.get("/customers/:id", requireFlag("customer_management"), async (c) => {
  const u = await c.env.DB.prepare("SELECT id, name, email, phone, created_at FROM customers WHERE id = ? AND store_id = ?").bind(c.req.param("id"), c.get("store").id).first<{ id: string; name: string; email: string; phone: string | null; created_at: number }>()
  if (!u) return fail(c, 404, "not_found", "Customer not found")
  const orders = await c.env.DB.prepare(`SELECT id, number, status, total_paise, created_at FROM orders WHERE customer_id = ? AND store_id = ? AND status != 'pending' ORDER BY created_at DESC LIMIT 50`).bind(u.id, c.get("store").id).all()
  return c.json({ customer: { id: u.id, name: u.name, email: u.email, phone: u.phone, joinedAt: u.created_at }, orders: orders.results })
})

// ---- audit log ----
adminInsights.get("/audit", requireFlag("admin_audit_log"), async (c) => {
  const before = Number(c.req.query("before")) || Date.now() + 1
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.meta, a.created_at, a.actor_type, s.name actor FROM audit_log a LEFT JOIN staff s ON s.id = a.actor_id AND a.actor_type = 'staff'
     WHERE a.store_id = ? AND a.created_at < ? ORDER BY a.created_at DESC LIMIT 50`,
  ).bind(c.get("store").id, before).all<{ id: string; action: string; entity: string | null; entity_id: string | null; meta: string | null; created_at: number; actor_type: string; actor: string | null }>()
  return c.json({ entries: results.map((r) => ({ id: r.id, action: r.action, entity: r.entity, entityId: r.entity_id, meta: r.meta ? JSON.parse(r.meta) : null, at: r.created_at, actor: r.actor ?? (r.actor_type === "system" ? "System" : "Unknown") })), next: results.length === 50 ? results[49].created_at : null })
})

// ---- homepage builder (draft + publish) ----
type HomeRow = { live: string | null; draft: string | null }
const loadHome = async (c: Parameters<typeof adminStore>[0]) => {
  const r = await c.env.DB.prepare("SELECT live, draft FROM home_config WHERE store_id = ?").bind(c.get("store").id).first<HomeRow>()
  const parse = (t: string | null) => { const p = t ? homeConfigSchema.safeParse(JSON.parse(t)) : null; return p?.success ? p.data : null }
  const live = parse(r?.live ?? null) ?? DEFAULT_HOME(c.get("store").name)
  return { live, draft: parse(r?.draft ?? null) }
}
const homeView = async (c: Parameters<typeof adminStore>[0]) => { const h = await loadHome(c); return { live: h.live, draft: h.draft, effective: h.draft ?? h.live, hasChanges: h.draft !== null } }

adminInsights.get("/home", requireFlag("homepage_builder"), async (c) => c.json(await homeView(c)))
adminInsights.put("/home", requireFlag("homepage_builder"), body(homeConfigSchema), async (c) => {
  await c.env.DB.prepare("INSERT INTO home_config (store_id, draft, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (store_id) DO UPDATE SET draft = ?2, updated_at = ?3").bind(c.get("store").id, JSON.stringify(c.req.valid("json")), Date.now()).run()
  return c.json(await homeView(c))
})
adminInsights.post("/home/discard", requireFlag("homepage_builder"), async (c) => {
  await c.env.DB.prepare("UPDATE home_config SET draft = NULL, updated_at = ? WHERE store_id = ?").bind(Date.now(), c.get("store").id).run()
  return c.json(await homeView(c))
})
adminInsights.post("/home/publish", requireFlag("homepage_builder"), async (c) => {
  const r = await c.env.DB.prepare("UPDATE home_config SET live = draft, draft = NULL, updated_at = ?2 WHERE store_id = ?1 AND draft IS NOT NULL").bind(c.get("store").id, Date.now()).run()
  if (r.meta.changes !== 1) return fail(c, 409, "nothing_to_publish", "There are no homepage changes to publish")
  await audit(c, "home.publish", "home", null)
  revalidateStorefront(c)
  return c.json(await homeView(c))
})

export type { HomeConfig }
