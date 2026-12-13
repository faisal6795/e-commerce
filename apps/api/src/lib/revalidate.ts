import type { Context } from "hono"
import type { AppEnv } from "../env"

/**
 * Asks the web app to drop its cached catalog for this store. Best effort and off the request path: Publish has
 * already succeeded, and the 60s storefront cache is the fallback if this call fails.
 */
export function revalidateStorefront(c: Context<AppEnv>) {
  const secret = c.env.REVALIDATE_SECRET
  if (!secret) return
  const task = fetch(`${c.env.APP_URL}/revalidate`, { method: "POST", headers: { "x-revalidate-secret": secret, "content-type": "application/json" }, body: JSON.stringify({ slug: c.get("store").slug }) })
    .then((r) => { if (!r.ok) console.error(`[revalidate] ${r.status}`) })
    .catch((e) => console.error("[revalidate] failed", (e as Error).message))
  try { c.executionCtx.waitUntil(task) } catch { void task }
}

export async function audit(c: Context<AppEnv>, action: string, entity: string, entityId: string | null, meta: object = {}) {
  await c.env.DB.prepare("INSERT INTO audit_log (id, store_id, actor_type, actor_id, action, entity, entity_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), c.get("store").id, "staff", c.get("staff").id, action, entity, entityId, JSON.stringify(meta), Date.now()).run()
}
