import { eq } from "drizzle-orm"
import { createMiddleware } from "hono/factory"
import { FLAGS, FLAG_KEYS, type FlagKey, type FlagState } from "@ecom/shared"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { fail } from "./http"

const TTL_MS = 15_000
const cache = new Map<string, { at: number; flags: FlagState }>()

/** Tests (and a flag flip) drop cached state; other isolates converge within TTL_MS. */
export const clearFlagCache = (storeId?: string) => (storeId ? cache.delete(storeId) : cache.clear())

/** Registry defaults overlaid with this store's overrides. */
export async function loadFlags(d1: D1Database, storeId: string): Promise<FlagState> {
  const hit = cache.get(storeId)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.flags
  const rows = await getDb(d1).select().from(schema.storeFeatureFlags).where(eq(schema.storeFeatureFlags.storeId, storeId))
  const flags = Object.fromEntries(FLAG_KEYS.map((k) => [k, FLAGS[k].default])) as FlagState
  for (const r of rows) if (r.key in flags) flags[r.key as FlagKey] = r.enabled
  cache.set(storeId, { at: Date.now(), flags })
  return flags
}

/** Server-side enforcement: 403 when the feature is off for the request's store. Works on shop (store header) and admin (staff's store) routes. */
export const requireFlag = (key: FlagKey) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const storeId = c.get("store")?.id ?? c.get("staff")?.storeId
    if (!storeId) return fail(c, 400, "store_required", "Missing store")
    if (!(await loadFlags(c.env.DB, storeId))[key]) return fail(c, 403, "feature_disabled", `${FLAGS[key].label} is not enabled for this store`)
    await next()
  })
