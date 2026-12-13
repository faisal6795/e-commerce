// Generates apps/api/.dev.vars (gitignored) from the root .env so `wrangler dev` sees the same values.
// Run: node --env-file=.env scripts/sync-env.mjs
import { writeFileSync } from "node:fs"

const KEYS = ["APP_URL", "SESSION_SECRET", "REVALIDATE_SECRET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "BREVO_API_KEY", "EMAIL_FROM", "EMAIL_FROM_NAME"]
const lines = KEYS.filter((k) => process.env[k]).map((k) => `${k}=${process.env[k]}`)
if (!process.env.SESSION_SECRET) {
  console.error("SESSION_SECRET is missing in .env")
  process.exit(1)
}
writeFileSync("apps/api/.dev.vars", lines.join("\n") + "\n")
console.log(`Wrote apps/api/.dev.vars (${lines.length} values)`)
