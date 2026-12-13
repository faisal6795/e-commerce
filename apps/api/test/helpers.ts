import { env } from "cloudflare:workers"
import { SELF } from "cloudflare:test"
import { vi } from "vitest"
import { hashPassword } from "../src/crypto"
import { clearFlagCache } from "../src/lib/flags"

let rzpSeq = 0
export const PASSWORD = "correct-horse-battery"

export async function resetDb() {
  rzpSeq = 0
  clearFlagCache()
  for (const t of ["home_config", "wishlist_items", "reviews", "coupons", "payment_events", "order_items", "orders", "cart_items", "carts", "addresses", "product_variants", "products", "categories", "store_feature_flags", "audit_log", "rate_limits", "auth_tokens", "sessions", "customers", "staff", "order_counters", "stores"]) await env.DB.prepare(`DELETE FROM ${t}`).run()
}

export async function makeStore(slug: string, status: "active" | "suspended" = "active") {
  const id = crypto.randomUUID()
  await env.DB.prepare("INSERT INTO stores (id, slug, name, status, created_at, updated_at) VALUES (?,?,?,?,?,?)").bind(id, slug, `Store ${slug}`, status, Date.now(), Date.now()).run()
  await env.DB.prepare("INSERT INTO order_counters (store_id) VALUES (?)").bind(id).run()
  return id
}

export async function makeStaff(role: "superadmin" | "admin", email: string, storeId: string | null) {
  const id = crypto.randomUUID()
  await env.DB.prepare("INSERT INTO staff (id, store_id, email, password_hash, name, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(id, storeId, email, await hashPassword(PASSWORD), "Test Staff", role, Date.now(), Date.now())
    .run()
  return id
}

/** Minimal HTTP client that keeps cookies per instance and optionally pins a store. */
export function client(storeSlug?: string) {
  const jar = new Map<string, string>()
  const call = async (method: string, path: string, json?: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" }
    if (storeSlug) headers["x-store-slug"] = storeSlug
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
    const res = await SELF.fetch(`http://api.test${path}`, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) })
    for (const sc of (res.headers as unknown as { getSetCookie(): string[] }).getSetCookie()) {
      const [pair, ...attrs] = sc.split("; ")
      const [k, v] = pair.split("=")
      if (!v || attrs.some((a: string) => a.toLowerCase() === "max-age=0")) jar.delete(k)
      else jar.set(k, v)
    }
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, cookies: new Map(jar) }
  }
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b?: unknown) => call("POST", p, b ?? {}),
    patch: (p: string, b?: unknown) => call("PATCH", p, b ?? {}),
    put: (p: string, b?: unknown) => call("PUT", p, b ?? {}),
    delete: (p: string) => call("DELETE", p),
    jar,
  }
}

/** Captures the console-logged email (no BREVO_API_KEY in tests) and extracts the token from its link. */
export function captureEmails() {
  const spy = vi.spyOn(console, "log")
  return {
    lastToken() {
      const line = spy.mock.calls.map((c) => String(c[0])).reverse().find((l) => l.includes("[email:console]"))
      const m = line?.match(/token=([A-Za-z0-9_-]+)/)
      if (!m) throw new Error("no email token captured")
      return m[1]
    },
    count: () => spy.mock.calls.filter((c) => String(c[0]).includes("[email:console]")).length,
    lines: () => spy.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("[email:console]")),
    restore: () => spy.mockRestore(),
  }
}

export async function makeCategory(storeId: string, slug: string, published = true) {
  const id = crypto.randomUUID()
  await env.DB.prepare("INSERT INTO categories (id, store_id, slug, name, is_published, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").bind(id, storeId, slug, `Cat ${slug}`, published ? 1 : 0, Date.now(), Date.now()).run()
  return id
}

type ProductOpts = { title?: string; price?: number; compareAt?: number | null; stock?: number; published?: boolean; featured?: boolean; categoryId?: string | null; deleted?: boolean; at?: number; draft?: object; description?: string }
export async function makeProduct(storeId: string, slug: string, o: ProductOpts = {}) {
  const id = crypto.randomUUID()
  const now = o.at ?? Date.now()
  await env.DB.prepare(
    "INSERT INTO products (id, store_id, slug, title, description, category_id, image_keys, is_published, is_featured, draft, published_at, deleted_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).bind(id, storeId, slug, o.title ?? `Product ${slug}`, o.description ?? "", o.categoryId ?? null, "[]", o.published === false ? 0 : 1, o.featured ? 1 : 0, o.draft ? JSON.stringify(o.draft) : null, now, o.deleted ? now : null, now, now).run()
  await env.DB.prepare(
    "INSERT INTO product_variants (id, store_id, product_id, sku, title, options, price_paise, compare_at_paise, tax_bps, stock, is_default, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).bind(crypto.randomUUID(), storeId, id, `SKU-${slug}`, "Default", "{}", o.price ?? 10000, o.compareAt ?? null, 1800, o.stock ?? 10, 1, 0, now, now).run()
  return id
}

export async function variantOf(productId: string) {
  return (await env.DB.prepare("SELECT id FROM product_variants WHERE product_id = ? AND is_default = 1").bind(productId).first<{ id: string }>())!.id
}
export async function registerBuyer(c: ReturnType<typeof client>, email: string) {
  return c.post("/auth/register", { name: "Buyer", email, password: PASSWORD })
}

export const ADDRESS = { fullName: "Bob Buyer", phone: "9876543210", line1: "12 MG Road", city: "Pune", state: "Maharashtra", postalCode: "411001" }

export async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Stubs ONLY outbound Razorpay calls; everything else passes through. Returns the recorded calls. */
export function mockRazorpay(opts: { failCreate?: boolean; payment?: (id: string) => object } = {}) {
  const real = globalThis.fetch
  const calls: { url: string; method: string }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith("https://api.razorpay.com")) return real(input as never, init)
    calls.push({ url, method: init?.method ?? "GET" })
    if (url.endsWith("/v1/orders")) {
      if (opts.failCreate) return new Response("{}", { status: 500 })
      const b = JSON.parse(String(init?.body))
      return Response.json({ id: `order_test${++rzpSeq}`, amount: b.amount, currency: "INR" })
    }
    const id = decodeURIComponent(url.split("/payments/")[1])
    return Response.json(opts.payment?.(id) ?? { id, status: "captured" })
  })
  return { calls, restore: () => vi.restoreAllMocks() }
}

/** A buyer with items in the cart, ready to pay. */
export async function buyerWithCart(slug: string, email: string, items: [variantId: string, qty: number][]) {
  const c = client(slug)
  await registerBuyer(c, email)
  for (const [variantId, quantity] of items) await c.post("/cart/items", { variantId, quantity })
  return c
}

export async function adminFor(storeId: string, email = `admin-${storeId.slice(0, 6)}@example.com`) {
  await makeStaff("admin", email, storeId)
  const c = client()
  const r = await c.post("/staff/auth/login", { email, password: PASSWORD })
  if (r.status !== 200) throw new Error("admin login failed")
  return c
}

export const prod = (o: { title?: string; slug?: string; sku?: string; price?: number; compareAt?: number | null; stock?: number; categoryId?: string | null; imageKeys?: string[] } = {}) => ({
  title: o.title ?? "Test Product", slug: o.slug ?? "test-product", description: "A fine product", categoryId: o.categoryId ?? null, imageKeys: o.imageKeys ?? [], isFeatured: false,
  variant: { sku: o.sku ?? "SKU-1", pricePaise: o.price ?? 10000, compareAtPaise: o.compareAt ?? null, taxBps: 1800 }, stock: o.stock ?? 5,
})

export async function enable(storeId: string, ...keys: string[]) {
  for (const key of keys) await env.DB.prepare("INSERT INTO store_feature_flags (store_id, key, enabled, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT (store_id, key) DO UPDATE SET enabled = 1").bind(storeId, key, Date.now()).run()
  clearFlagCache()
}
export const coupon = (o: Partial<{ code: string; type: "percent" | "fixed"; value: number; minSubtotalPaise: number; maxUses: number | null; startsAt: number | null; expiresAt: number | null; isActive: boolean }> = {}) => ({
  code: "SAVE10", type: "percent" as const, value: 10, minSubtotalPaise: 0, maxUses: null, startsAt: null, expiresAt: null, isActive: true, ...o,
})
