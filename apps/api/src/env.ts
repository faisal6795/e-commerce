import type { stores } from "./db/schema"

/** Bindings and secrets. Secrets are provided through `.dev.vars` (generated from the root .env) or `wrangler secret`. */
export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  APP_URL: string
  SESSION_SECRET: string
  REVALIDATE_SECRET?: string
  RAZORPAY_KEY_ID?: string
  RAZORPAY_KEY_SECRET?: string
  RAZORPAY_WEBHOOK_SECRET?: string
  BREVO_API_KEY?: string
  EMAIL_FROM?: string
  EMAIL_FROM_NAME?: string
}

export type StoreRow = typeof stores.$inferSelect
export type StaffCtx = { id: string; email: string; name: string; role: "superadmin" | "admin"; storeId: string | null }
export type CustomerCtx = { id: string; storeId: string; email: string; name: string; emailVerified: boolean }

export type AppEnv = {
  Bindings: Env
  Variables: { store: StoreRow; staff: StaffCtx; customer: CustomerCtx }
}
