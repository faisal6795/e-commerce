import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { forgotPasswordSchema, loginSchema, resetPasswordSchema } from "@ecom/shared"
import { clearSessionCookie, requireStaff, sessionCookie, setSessionCookie, viewedStore } from "../auth/middleware"
import { consumeToken, createSession, destroyAllSessions, destroySession, issueToken } from "../auth/service"
import { hashPassword, verifyPassword } from "../crypto"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { emails, sendEmail } from "../lib/email"
import { body, clientIp, fail } from "../lib/http"
import { limit } from "../lib/rate-limit"

const DUMMY_HASH = "pbkdf2$100000$pL3E8YR7VVq/QYpaDymcYA==$dj6ZbvS7WYDYD9XIoWSYyYfXia14lST8/Xe2lMPEBHs="

/** Admin and superadmin share these endpoints; the role comes from the account, never from the client. */
export const staffAuth = new Hono<AppEnv>()

staffAuth.post("/login", body(loginSchema), async (c) => {
  const { email, password } = c.req.valid("json")
  const limited = (await limit(c, `slogin:${clientIp(c)}`, 20, 15 * 60_000)) ?? (await limit(c, `slogin:${email}`, 6, 15 * 60_000))
  if (limited) return limited
  const db = getDb(c.env.DB)
  const [u] = await db.select().from(schema.staff).where(eq(schema.staff.email, email)).limit(1)
  const ok = await verifyPassword(password, u?.passwordHash ?? DUMMY_HASH)
  if (!u || !ok) return fail(c, 401, "invalid_credentials", "Incorrect email or password")
  if (u.status !== "active") return fail(c, 403, "suspended", "This account has been disabled")
  setSessionCookie(c, "staff", await createSession(db, c.env.SESSION_SECRET, { type: "staff", id: u.id, storeId: u.storeId }))
  return c.json({ user: { id: u.id, email: u.email, name: u.name, role: u.role, storeId: u.storeId } })
})

staffAuth.post("/logout", async (c) => {
  const token = sessionCookie(c, "staff")
  if (token) await destroySession(getDb(c.env.DB), c.env.SESSION_SECRET, token)
  clearSessionCookie(c, "staff")
  return c.json({ ok: true })
})

staffAuth.get("/me", requireStaff("superadmin", "admin"), async (c) => {
  const v = c.get("staff").role === "superadmin" ? await viewedStore(c) : null
  return c.json({ user: c.get("staff"), viewingStore: v ? { id: v.id, name: v.name, slug: v.slug } : null })
})

staffAuth.post("/forgot-password", body(forgotPasswordSchema), async (c) => {
  const { email } = c.req.valid("json")
  const limited = (await limit(c, `sforgot:${clientIp(c)}`, 10, 3600_000)) ?? (await limit(c, `sforgot:${email}`, 3, 3600_000))
  if (limited) return limited
  const db = getDb(c.env.DB)
  const [u] = await db.select().from(schema.staff).where(eq(schema.staff.email, email)).limit(1)
  if (u && u.status === "active" && u.passwordHash !== "!") {
    const token = await issueToken(db, c.env.SESSION_SECRET, "reset_password", "staff", u.id)
    await sendEmail(c.env, { to: u.email, ...emails.resetPassword("Admin", u.name, `${c.env.APP_URL}/admin/reset-password?token=${token}`) })
  }
  return c.json({ ok: true })
})

staffAuth.post("/reset-password", body(resetPasswordSchema), async (c) => {
  const limited = await limit(c, `sreset:${clientIp(c)}`, 20, 15 * 60_000)
  if (limited) return limited
  const db = getDb(c.env.DB)
  const { token, password } = c.req.valid("json")
  const id = await consumeToken(db, c.env.SESSION_SECRET, token, "reset_password", "staff")
  if (!id) return fail(c, 400, "invalid_token", "This link is invalid or has expired")
  await db.update(schema.staff).set({ passwordHash: await hashPassword(password), updatedAt: Date.now() }).where(eq(schema.staff.id, id))
  await destroyAllSessions(db, "staff", id)
  return c.json({ ok: true })
})

/** Invited admins choose their password here; the invite token is single-use. */
staffAuth.post("/accept-invite", body(resetPasswordSchema), async (c) => {
  const limited = await limit(c, `invite:${clientIp(c)}`, 20, 15 * 60_000)
  if (limited) return limited
  const db = getDb(c.env.DB)
  const { token, password } = c.req.valid("json")
  const id = await consumeToken(db, c.env.SESSION_SECRET, token, "invite", "staff")
  if (!id) return fail(c, 400, "invalid_token", "This invitation is invalid or has expired")
  await db.update(schema.staff).set({ passwordHash: await hashPassword(password), emailVerifiedAt: Date.now(), updatedAt: Date.now() }).where(eq(schema.staff.id, id))
  return c.json({ ok: true })
})
