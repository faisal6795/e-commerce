import { Hono } from "hono"
import { adminStore, requireStaff, withStore } from "../auth/middleware"
import type { AppEnv } from "../env"
import { loadFlags } from "../lib/flags"

/** Read-only flag state for the storefront. Not secret: it only decides which UI to show. */
export const shopFlags = new Hono<AppEnv>()
shopFlags.get("/", withStore, async (c) => c.json({ flags: await loadFlags(c.env.DB, c.get("store").id) }))

/** The same, for the signed-in admin's own store. */
export const adminFlags = new Hono<AppEnv>()
adminFlags.get("/", requireStaff("admin", "superadmin"), adminStore, async (c) => c.json({ flags: await loadFlags(c.env.DB, c.get("store").id) }))
