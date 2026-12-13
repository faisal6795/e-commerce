import { Hono } from "hono"
import { secureHeaders } from "hono/secure-headers"
import type { AppEnv, Env } from "./env"
import { expireStaleOrders } from "./lib/orders"
import { purgeRateLimits } from "./lib/rate-limit"
import { checkout } from "./routes/checkout"
import { adminInsights } from "./routes/admin-insights"
import { adminVariants } from "./routes/admin-variants"
import { adminFeatures } from "./routes/admin-features"
import { adminOps } from "./routes/admin-ops"
import { adminCatalog } from "./routes/admin-catalog"
import { account } from "./routes/account"
import { cart } from "./routes/cart"
import { catalog } from "./routes/catalog"
import { customerAuth } from "./routes/customer-auth"
import { adminFlags, shopFlags } from "./routes/flags"
import { media } from "./routes/media"
import { reviews } from "./routes/reviews"
import { staffAuth } from "./routes/staff-auth"
import { webhooks } from "./routes/webhooks"
import { wishlist } from "./routes/wishlist"
import { superadminTools } from "./routes/superadmin-tools"
import { superadmin } from "./routes/superadmin"

export type { Env }

export const app = new Hono<AppEnv>()

app.use("*", secureHeaders())
// Mutations must come from our own web app (the web app proxies /api/*, so Origin is APP_URL).
app.use("*", async (c, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("origin")
    if (origin && origin !== new URL(c.env.APP_URL).origin) return c.json({ error: { code: "bad_origin", message: "Origin not allowed" } }, 403)
  }
  await next()
})

app.get("/health", (c) => c.json({ ok: true }))
app.route("/auth", customerAuth)
app.route("/staff/auth", staffAuth)
app.route("/superadmin", superadmin)
app.route("/superadmin", superadminTools)
app.route("/flags", shopFlags)
app.route("/catalog", catalog)
app.route("/cart", cart)
app.route("/account", account)
app.route("/checkout", checkout)
app.route("/webhooks", webhooks)
app.route("/media", media)
app.route("/admin/flags", adminFlags)
app.route("/admin", adminCatalog)
app.route("/admin", adminOps)
app.route("/admin", adminFeatures)
app.route("/admin", adminVariants)
app.route("/admin", adminInsights)
app.route("/reviews", reviews)
app.route("/wishlist", wishlist)

app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found" } }, 404))
app.onError((e, c) => {
  console.error("[api] unhandled", e)
  return c.json({ error: { code: "server_error", message: "Something went wrong. Please try again." } }, 500)
})

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(Promise.all([purgeRateLimits(env.DB), expireStaleOrders(env.DB)]))
  },
} satisfies ExportedHandler<Env>
