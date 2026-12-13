// One place for credentials: the root .env. This copies what each app needs into its own gitignored file.
//   apps/api/.dev.vars     -> read by `wrangler dev`
//   apps/web/.env.local    -> read by `next dev` / `next start`
// Run: node --env-file=.env scripts/sync-env.mjs
import { writeFileSync } from "node:fs"

const API_KEYS = ["APP_URL", "SESSION_SECRET", "REVALIDATE_SECRET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "BREVO_API_KEY", "EMAIL_FROM", "EMAIL_FROM_NAME"]
const WEB_KEYS = ["API_URL", "REVALIDATE_SECRET", "NEXT_PUBLIC_STORE_SLUG", "NEXT_PUBLIC_STORE_NAME"]
const pick = (keys) => keys.filter((k) => process.env[k]).map((k) => `${k}=${process.env[k]}`)

if (!process.env.SESSION_SECRET) {
  console.error("SESSION_SECRET is missing in .env")
  process.exit(1)
}
const api = pick(API_KEYS), web = pick(WEB_KEYS)
writeFileSync("apps/api/.dev.vars", api.join("\n") + "\n")
writeFileSync("apps/web/.env.local", web.join("\n") + "\n")
console.log(`Wrote apps/api/.dev.vars (${api.length}) and apps/web/.env.local (${web.length})`)
