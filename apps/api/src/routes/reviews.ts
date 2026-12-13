import { Hono } from "hono"
import { reviewSchema, type ReviewDto, type ReviewSummary } from "@ecom/shared"
import { requireCustomer, withStore } from "../auth/middleware"
import type { AppEnv } from "../env"
import { requireFlag } from "../lib/flags"
import { body, fail } from "../lib/http"
import { limit } from "../lib/rate-limit"

export const reviews = new Hono<AppEnv>()
reviews.use("*", withStore, requireFlag("reviews"))

const BOUGHT = `EXISTS (SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id JOIN product_variants v ON v.id = i.variant_id
  WHERE o.customer_id = ?1 AND o.store_id = ?2 AND o.status IN ('paid','processing','shipped','delivered') AND v.product_id = ?3)`

const liveProduct = (c: Parameters<typeof withStore>[0], slug: string) =>
  c.env.DB.prepare("SELECT id FROM products WHERE store_id = ? AND slug = ? AND is_published = 1 AND deleted_at IS NULL").bind(c.get("store").id, slug).first<{ id: string }>()

/** Approved reviews only, with a summary. Author is first name + initial: no emails leave the server. */
reviews.get("/product/:slug", async (c) => {
  const p = await liveProduct(c, c.req.param("slug"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.rating, r.title, r.body, r.is_verified_buyer, r.created_at, u.name FROM reviews r JOIN customers u ON u.id = r.customer_id
     WHERE r.product_id = ? AND r.store_id = ? AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 50`,
  ).bind(p.id, c.get("store").id).all<{ id: string; rating: number; title: string | null; body: string | null; is_verified_buyer: number; created_at: number; name: string }>()
  const dist: ReviewSummary["distribution"] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const all = await c.env.DB.prepare("SELECT rating, COUNT(*) n FROM reviews WHERE product_id = ? AND store_id = ? AND status = 'approved' GROUP BY rating").bind(p.id, c.get("store").id).all<{ rating: 1 | 2 | 3 | 4 | 5; n: number }>()
  let total = 0, sum = 0
  for (const r of all.results) { dist[r.rating] = r.n; total += r.n; sum += r.rating * r.n }
  const items: ReviewDto[] = results.map((r) => {
    const [first, ...rest] = r.name.trim().split(/\s+/)
    return { id: r.id, rating: r.rating, title: r.title, body: r.body, author: rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first, isVerifiedBuyer: r.is_verified_buyer === 1, createdAt: r.created_at }
  })
  return c.json({ reviews: items, summary: { average: total ? Math.round((sum / total) * 10) / 10 : 0, count: total, distribution: dist } satisfies ReviewSummary })
})

/** Can THIS buyer review this product? (bought it, and hasn't already) */
reviews.get("/mine/:slug", requireCustomer, async (c) => {
  const p = await liveProduct(c, c.req.param("slug"))
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const bought = await c.env.DB.prepare(`SELECT ${BOUGHT} AS ok`).bind(c.get("customer").id, c.get("store").id, p.id).first<{ ok: number }>()
  const mine = await c.env.DB.prepare("SELECT status FROM reviews WHERE product_id = ? AND customer_id = ?").bind(p.id, c.get("customer").id).first<{ status: string }>()
  return c.json({ canReview: bought?.ok === 1 && !mine, hasBought: bought?.ok === 1, existingStatus: mine?.status ?? null })
})

reviews.post("/", requireCustomer, body(reviewSchema), async (c) => {
  const limited = await limit(c, `review:${c.get("customer").id}`, 10, 3600_000)
  if (limited) return limited
  const d = c.req.valid("json")
  const p = await liveProduct(c, d.productSlug)
  if (!p) return fail(c, 404, "not_found", "Product not found")
  const bought = await c.env.DB.prepare(`SELECT ${BOUGHT} AS ok`).bind(c.get("customer").id, c.get("store").id, p.id).first<{ ok: number }>()
  if (bought?.ok !== 1) return fail(c, 403, "not_a_buyer", "Only customers who bought this product can review it")
  try {
    await c.env.DB.prepare("INSERT INTO reviews (id, store_id, product_id, customer_id, rating, title, body, is_verified_buyer, status, created_at) VALUES (?,?,?,?,?,?,?,1,'pending',?)")
      .bind(crypto.randomUUID(), c.get("store").id, p.id, c.get("customer").id, d.rating, d.title || null, d.body || null, Date.now()).run()
  } catch (e) {
    if (String((e as Error).message + String((e as { cause?: unknown }).cause)).includes("UNIQUE")) return fail(c, 409, "already_reviewed", "You've already reviewed this product")
    throw e
  }
  return c.json({ ok: true, status: "pending" }, 201)
})
