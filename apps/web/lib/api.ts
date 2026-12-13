// Browser-side API client. All calls go to same-origin /api/* (rewritten to the Worker).
export const STORE_SLUG = process.env.NEXT_PUBLIC_STORE_SLUG ?? "demo"

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string; fields: Record<string, string> }

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", "x-store-slug": STORE_SLUG },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    const json = await res.json().catch(() => ({}))
    if (res.ok) return { ok: true, data: json as T }
    const fields: Record<string, string> = {}
    for (const i of json?.error?.issues ?? []) fields[i.path] ||= i.message
    return { ok: false, status: res.status, code: json?.error?.code ?? "error", message: json?.error?.message ?? "Something went wrong. Please try again.", fields }
  } catch {
    return { ok: false, status: 0, code: "network", message: "Can't reach the server. Check your connection and try again.", fields: {} }
  }
}

/** Only same-site relative paths may be used as post-login redirects (prevents open redirects). */
export const safeNext = (next: string | null | undefined, fallback = "/") =>
  next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : fallback

export const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Demo Store"
