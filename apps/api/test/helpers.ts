import { env } from "cloudflare:workers"
import { SELF } from "cloudflare:test"
import { vi } from "vitest"
import { hashPassword } from "../src/crypto"
import { clearFlagCache } from "../src/lib/flags"

export const PASSWORD = "correct-horse-battery"

export async function resetDb() {
  clearFlagCache()
  for (const t of ["store_feature_flags", "audit_log", "rate_limits", "auth_tokens", "sessions", "customers", "staff", "order_counters", "stores"]) await env.DB.prepare(`DELETE FROM ${t}`).run()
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
    restore: () => spy.mockRestore(),
  }
}
