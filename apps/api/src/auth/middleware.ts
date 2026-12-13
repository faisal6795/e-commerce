import { and, eq } from "drizzle-orm"
import type { Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"
import { createMiddleware } from "hono/factory"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { fail } from "../lib/http"
import { getSession, SESSION_TTL_MS, type PrincipalType } from "./service"

const COOKIE: Record<PrincipalType, string> = { staff: "ecom_staff", customer: "ecom_customer" }
const isSecure = (c: Context<AppEnv>) => c.env.APP_URL.startsWith("https://")

export function setSessionCookie(c: Context<AppEnv>, type: PrincipalType, token: string) {
  setCookie(c, COOKIE[type], token, { httpOnly: true, secure: isSecure(c), sameSite: "Lax", path: "/", maxAge: SESSION_TTL_MS[type] / 1000 })
}
export const clearSessionCookie = (c: Context<AppEnv>, type: PrincipalType) => deleteCookie(c, COOKIE[type], { path: "/", secure: isSecure(c) })
export const sessionCookie = (c: Context<AppEnv>, type: PrincipalType) => getCookie(c, COOKIE[type])

/** Resolves the active store from the `x-store-slug` header (set by the web app from its hostname/config). */
export const withStore = createMiddleware<AppEnv>(async (c, next) => {
  const slug = c.req.header("x-store-slug")
  if (!slug) return fail(c, 400, "store_required", "Missing store")
  const [store] = await getDb(c.env.DB).select().from(schema.stores).where(and(eq(schema.stores.slug, slug), eq(schema.stores.status, "active"))).limit(1)
  if (!store) return fail(c, 404, "store_not_found", "Store not found")
  c.set("store", store)
  await next()
})

/** Loads the signed-in customer for the resolved store, or null. The session must belong to this store. */
export async function loadCustomer(c: Context<AppEnv>) {
  const token = sessionCookie(c, "customer")
  if (!token) return null
  const db = getDb(c.env.DB)
  const session = await getSession(db, c.env.SESSION_SECRET, token, "customer")
  const store = c.get("store")
  if (!session || session.storeId !== store.id) return null
  const [u] = await db.select().from(schema.customers).where(eq(schema.customers.id, session.principalId)).limit(1)
  if (!u || u.status !== "active" || u.storeId !== store.id) return null
  return { id: u.id, storeId: u.storeId, email: u.email, name: u.name, emailVerified: u.emailVerifiedAt !== null }
}

export const requireCustomer = createMiddleware<AppEnv>(async (c, next) => {
  const customer = await loadCustomer(c)
  if (!customer) return fail(c, 401, "unauthenticated", "Please sign in")
  c.set("customer", customer)
  await next()
})

/** Staff guard. Admins are additionally bound to an active store; superadmin has no store. */
export const requireStaff = (...roles: Array<"superadmin" | "admin">) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const token = sessionCookie(c, "staff")
    if (!token) return fail(c, 401, "unauthenticated", "Please sign in")
    const db = getDb(c.env.DB)
    const session = await getSession(db, c.env.SESSION_SECRET, token, "staff")
    if (!session) return fail(c, 401, "unauthenticated", "Please sign in")
    const [u] = await db.select().from(schema.staff).where(eq(schema.staff.id, session.principalId)).limit(1)
    if (!u || u.status !== "active") return fail(c, 401, "unauthenticated", "Please sign in")
    if (!roles.includes(u.role)) return fail(c, 403, "forbidden", "You do not have access to this area")
    if (u.role === "admin") {
      const [s] = await db.select({ status: schema.stores.status }).from(schema.stores).where(eq(schema.stores.id, u.storeId!)).limit(1)
      if (s?.status !== "active") return fail(c, 403, "store_suspended", "This store is suspended")
    }
    c.set("staff", { id: u.id, email: u.email, name: u.name, role: u.role, storeId: u.storeId })
    await next()
  })

export const VIEW_STORE_COOKIE = "ecom_view_store"

/** The store a superadmin has chosen to manage. Always re-validated against the database, never trusted. */
export async function viewedStore(c: Context<AppEnv>) {
  const id = getCookie(c, VIEW_STORE_COOKIE)
  if (!id) return null
  const [store] = await getDb(c.env.DB).select().from(schema.stores).where(eq(schema.stores.id, id)).limit(1)
  return store ?? null
}

/**
 * Binds an /admin request to a store. Admins: THEIR store (from the staff record). Superadmin: the store they chose
 * to manage (cookie, validated against the database). Client input never selects the store for an admin.
 */
export const adminStore = createMiddleware<AppEnv>(async (c, next) => {
  const staff = c.get("staff")
  const store = staff.role === "superadmin" ? await viewedStore(c) : staff.storeId ? (await getDb(c.env.DB).select().from(schema.stores).where(eq(schema.stores.id, staff.storeId)).limit(1))[0] : null
  if (!store) return staff.role === "superadmin" ? fail(c, 400, "no_store_selected", "Choose a store to manage first") : fail(c, 403, "forbidden", "No store is linked to this account")
  c.set("store", store)
  await next()
})
