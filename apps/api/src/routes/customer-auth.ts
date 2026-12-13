import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, tokenSchema } from "@ecom/shared"
import { clearSessionCookie, loadCustomer, requireCustomer, sessionCookie, setSessionCookie, withStore } from "../auth/middleware"
import { consumeToken, createSession, destroyAllSessions, destroySession, issueToken } from "../auth/service"
import { hashPassword, verifyPassword } from "../crypto"
import { getDb, isUniqueViolation, schema } from "../db"
import type { AppEnv } from "../env"
import { emails, sendEmail } from "../lib/email"
import { body, clientIp, fail } from "../lib/http"
import { mergeGuestCart } from "../lib/cart"
import { limit } from "../lib/rate-limit"

// Valid-format hash of a throwaway password: verified against when the email is unknown so timing does not reveal accounts.
const DUMMY_HASH = "pbkdf2$100000$pL3E8YR7VVq/QYpaDymcYA==$dj6ZbvS7WYDYD9XIoWSYyYfXia14lST8/Xe2lMPEBHs="

const view = (u: { id: string; email: string; name: string; emailVerified: boolean }) => ({ id: u.id, email: u.email, name: u.name, emailVerified: u.emailVerified })

export const customerAuth = new Hono<AppEnv>()
customerAuth.use("*", withStore)

async function sendVerification(c: { env: AppEnv["Bindings"] }, store: { name: string; slug: string }, db: ReturnType<typeof getDb>, user: { id: string; email: string; name: string }) {
  const token = await issueToken(db, c.env.SESSION_SECRET, "verify_email", "customer", user.id)
  const url = `${c.env.APP_URL}/verify-email?token=${token}`
  await sendEmail(c.env, { to: user.email, ...emails.verifyEmail(store.name, user.name, url) })
}

customerAuth.post("/register", body(registerSchema), async (c) => {
  const limited = await limit(c, `register:${clientIp(c)}`, 10, 3600_000)
  if (limited) return limited
  const store = c.get("store")
  const { name, email, password, phone } = c.req.valid("json")
  const db = getDb(c.env.DB)
  try {
    const [user] = await db
      .insert(schema.customers)
      .values({ storeId: store.id, email, name, phone, passwordHash: await hashPassword(password) })
      .returning()
    await sendVerification(c, store, db, user)
    setSessionCookie(c, "customer", await createSession(db, c.env.SESSION_SECRET, { type: "customer", id: user.id, storeId: store.id }))
    await mergeGuestCart(c, user.id)
    return c.json({ user: view({ ...user, emailVerified: false }) }, 201)
  } catch (e) {
    if (isUniqueViolation(e)) return fail(c, 409, "email_taken", "An account with this email already exists. Try signing in.")
    throw e
  }
})

customerAuth.post("/login", body(loginSchema), async (c) => {
  const store = c.get("store")
  const { email, password } = c.req.valid("json")
  const limited = (await limit(c, `login:${clientIp(c)}`, 30, 15 * 60_000)) ?? (await limit(c, `login:${store.id}:${email}`, 8, 15 * 60_000))
  if (limited) return limited
  const db = getDb(c.env.DB)
  const [user] = await db.select().from(schema.customers).where(and(eq(schema.customers.storeId, store.id), eq(schema.customers.email, email))).limit(1)
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH)
  if (!user || !ok) return fail(c, 401, "invalid_credentials", "Incorrect email or password")
  if (user.status !== "active") return fail(c, 403, "blocked", "This account has been disabled")
  setSessionCookie(c, "customer", await createSession(db, c.env.SESSION_SECRET, { type: "customer", id: user.id, storeId: store.id }))
  await mergeGuestCart(c, user.id)
  return c.json({ user: view({ ...user, emailVerified: user.emailVerifiedAt !== null }) })
})

customerAuth.post("/logout", async (c) => {
  const token = sessionCookie(c, "customer")
  if (token) await destroySession(getDb(c.env.DB), c.env.SESSION_SECRET, token)
  clearSessionCookie(c, "customer")
  return c.json({ ok: true })
})

/** Always 200: guests are simply `user: null`. */
customerAuth.get("/me", async (c) => {
  const u = await loadCustomer(c)
  return c.json({ user: u ? view(u) : null })
})

customerAuth.post("/verify-email", body(tokenSchema), async (c) => {
  const limited = await limit(c, `verify:${clientIp(c)}`, 20, 15 * 60_000)
  if (limited) return limited
  const db = getDb(c.env.DB)
  const id = await consumeToken(db, c.env.SESSION_SECRET, c.req.valid("json").token, "verify_email", "customer")
  if (!id) return fail(c, 400, "invalid_token", "This link is invalid or has expired")
  await db.update(schema.customers).set({ emailVerifiedAt: Date.now() }).where(and(eq(schema.customers.id, id), eq(schema.customers.storeId, c.get("store").id)))
  return c.json({ ok: true })
})

customerAuth.post("/resend-verification", requireCustomer, async (c) => {
  const user = c.get("customer")
  if (user.emailVerified) return c.json({ ok: true })
  const limited = await limit(c, `resend:${user.id}`, 3, 3600_000)
  if (limited) return limited
  await sendVerification(c, c.get("store"), getDb(c.env.DB), user)
  return c.json({ ok: true })
})

/** Same response whether or not the account exists. */
customerAuth.post("/forgot-password", body(forgotPasswordSchema), async (c) => {
  const store = c.get("store")
  const { email } = c.req.valid("json")
  const limited = (await limit(c, `forgot:${clientIp(c)}`, 10, 3600_000)) ?? (await limit(c, `forgot:${store.id}:${email}`, 3, 3600_000))
  if (limited) return limited
  const db = getDb(c.env.DB)
  const [user] = await db.select().from(schema.customers).where(and(eq(schema.customers.storeId, store.id), eq(schema.customers.email, email))).limit(1)
  if (user && user.status === "active") {
    const token = await issueToken(db, c.env.SESSION_SECRET, "reset_password", "customer", user.id)
    await sendEmail(c.env, { to: user.email, ...emails.resetPassword(store.name, user.name, `${c.env.APP_URL}/reset-password?token=${token}`) })
  }
  return c.json({ ok: true })
})

customerAuth.post("/reset-password", body(resetPasswordSchema), async (c) => {
  const limited = await limit(c, `reset:${clientIp(c)}`, 20, 15 * 60_000)
  if (limited) return limited
  const db = getDb(c.env.DB)
  const { token, password } = c.req.valid("json")
  const id = await consumeToken(db, c.env.SESSION_SECRET, token, "reset_password", "customer")
  if (!id) return fail(c, 400, "invalid_token", "This link is invalid or has expired")
  // Reset proves control of the inbox, so it also verifies the email. All other sessions are revoked.
  await db
    .update(schema.customers)
    .set({ passwordHash: await hashPassword(password), emailVerifiedAt: Date.now(), updatedAt: Date.now() })
    .where(and(eq(schema.customers.id, id), eq(schema.customers.storeId, c.get("store").id)))
  await destroyAllSessions(db, "customer", id)
  return c.json({ ok: true })
})
