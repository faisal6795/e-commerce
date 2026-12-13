import type { Context } from "hono"
import type { AppEnv } from "../env"
import { fail } from "./http"

/** Atomic fixed-window counter in D1. Returns the hit count within the current window. */
export async function hit(d1: D1Database, key: string, windowMs: number) {
  const now = Date.now()
  const cutoff = now - windowMs
  const row = await d1
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
       RETURNING count`,
    )
    .bind(key, now, cutoff)
    .first<{ count: number }>()
  return row?.count ?? 1
}

/** Returns a 429 response when the limit is exceeded, otherwise null. */
export async function limit(c: Context<AppEnv>, key: string, max: number, windowMs: number) {
  const count = await hit(c.env.DB, key, windowMs)
  return count > max ? fail(c, 429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.") : null
}

export async function purgeRateLimits(d1: D1Database, olderThanMs = 24 * 3600_000) {
  await d1.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(Date.now() - olderThanMs).run()
}
