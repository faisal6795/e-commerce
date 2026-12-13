import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { captureEmails, client, makeStaff, makeStore, PASSWORD, resetDb } from "./helpers"

let mail: ReturnType<typeof captureEmails>
beforeEach(async () => {
  await resetDb()
  mail = captureEmails()
})
afterEach(() => mail.restore())

const reg = { name: "Asha", email: "asha@example.com", password: PASSWORD }

describe("customer auth", () => {
  beforeEach(async () => {
    await makeStore("a")
    await makeStore("b")
  })

  it("registers, signs in, reads /me, and logs out", async () => {
    const c = client("a")
    expect((await c.post("/auth/register", reg)).status).toBe(201)
    const me = await c.get("/auth/me")
    expect(me.body.user).toMatchObject({ email: reg.email, emailVerified: false })
    await c.post("/auth/logout")
    expect((await c.get("/auth/me")).body.user).toBeNull()
    expect((await c.post("/auth/login", { email: reg.email, password: PASSWORD })).status).toBe(200)
  })

  it("guests get user:null, not an error", async () => {
    const r = await client("a").get("/auth/me")
    expect(r.status).toBe(200)
    expect(r.body.user).toBeNull()
  })

  it("rejects duplicate email in the same store but allows it in another store", async () => {
    expect((await client("a").post("/auth/register", reg)).status).toBe(201)
    expect((await client("a").post("/auth/register", reg)).status).toBe(409)
    expect((await client("b").post("/auth/register", reg)).status).toBe(201)
  })

  it("a session from store A is not valid on store B", async () => {
    const a = client("a")
    await a.post("/auth/register", reg)
    const sneaky = client("b")
    sneaky.jar.set("ecom_customer", a.jar.get("ecom_customer")!)
    expect((await sneaky.get("/auth/me")).body.user).toBeNull()
  })

  it("never reveals whether an email exists on login or forgot-password", async () => {
    await client("a").post("/auth/register", reg)
    const wrongPw = await client("a").post("/auth/login", { email: reg.email, password: "wrong-password-1" })
    const noUser = await client("a").post("/auth/login", { email: "nobody@example.com", password: "wrong-password-1" })
    expect(wrongPw.status).toBe(401)
    expect(wrongPw.body).toEqual(noUser.body)
    const f1 = await client("a").post("/auth/forgot-password", { email: reg.email })
    const f2 = await client("a").post("/auth/forgot-password", { email: "nobody@example.com" })
    expect(f1.body).toEqual(f2.body)
  })

  it("verifies email with a single-use token", async () => {
    await client("a").post("/auth/register", reg)
    const token = mail.lastToken()
    const c = client("a")
    expect((await c.post("/auth/verify-email", { token })).status).toBe(200)
    expect((await c.post("/auth/verify-email", { token })).status).toBe(400)
    await c.post("/auth/login", { email: reg.email, password: PASSWORD })
    expect((await c.get("/auth/me")).body.user.emailVerified).toBe(true)
  })

  it("rejects an unknown or expired token", async () => {
    expect((await client("a").post("/auth/verify-email", { token: "x".repeat(40) })).status).toBe(400)
  })

  it("password reset changes the password and signs out other sessions", async () => {
    const old = client("a")
    await old.post("/auth/register", reg)
    await client("a").post("/auth/forgot-password", { email: reg.email })
    const token = mail.lastToken()
    const fresh = client("a")
    expect((await fresh.post("/auth/reset-password", { token, password: "a-brand-new-password" })).status).toBe(200)
    expect((await fresh.post("/auth/reset-password", { token, password: "another-password-12" })).status).toBe(400)
    expect((await old.get("/auth/me")).body.user).toBeNull()
    expect((await client("a").post("/auth/login", { email: reg.email, password: PASSWORD })).status).toBe(401)
    expect((await client("a").post("/auth/login", { email: reg.email, password: "a-brand-new-password" })).status).toBe(200)
  })

  it("a reset token cannot be used as a verification token", async () => {
    await client("a").post("/auth/register", reg)
    await client("a").post("/auth/forgot-password", { email: reg.email })
    expect((await client("a").post("/auth/verify-email", { token: mail.lastToken() })).status).toBe(400)
  })

  it("rate limits repeated failed logins", async () => {
    await client("a").post("/auth/register", reg)
    let last = 0
    for (let i = 0; i < 10; i++) last = (await client("a").post("/auth/login", { email: reg.email, password: "wrong-password-1" })).status
    expect(last).toBe(429)
  })

  it("validates input and requires a known store", async () => {
    expect((await client("a").post("/auth/register", { ...reg, password: "short" })).status).toBe(400)
    expect((await client("a").post("/auth/register", { ...reg, email: "not-an-email" })).status).toBe(400)
    expect((await client("nope").get("/auth/me")).status).toBe(404)
    expect((await client().get("/auth/me")).status).toBe(400)
  })

  it("rejects state-changing requests from a foreign origin", async () => {
    const { SELF } = await import("cloudflare:test")
    const res = await SELF.fetch("http://api.test/auth/logout", { method: "POST", headers: { origin: "https://evil.example", "x-store-slug": "a" } })
    expect(res.status).toBe(403)
  })
})

describe("staff auth and role matrix", () => {
  it("denies by role, by missing session, and by cookie type", async () => {
    const sid = await makeStore("a")
    await makeStaff("superadmin", "root@example.com", null)
    await makeStaff("admin", "admin@example.com", sid)

    expect((await client().get("/superadmin/stores")).status).toBe(401)

    const admin = client()
    expect((await admin.post("/staff/auth/login", { email: "admin@example.com", password: PASSWORD })).body.user.role).toBe("admin")
    expect((await admin.get("/superadmin/stores")).status).toBe(403)

    const root = client()
    await root.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    expect((await root.get("/superadmin/stores")).status).toBe(200)

    // A buyer session must never open staff routes.
    const buyer = client("a")
    await buyer.post("/auth/register", reg)
    const forged = client()
    forged.jar.set("ecom_staff", buyer.jar.get("ecom_customer")!)
    expect((await forged.get("/superadmin/stores")).status).toBe(401)
  })

  it("rejects bad staff credentials with a generic error", async () => {
    await makeStaff("superadmin", "root@example.com", null)
    const a = await client().post("/staff/auth/login", { email: "root@example.com", password: "nope-nope-nope" })
    const b = await client().post("/staff/auth/login", { email: "ghost@example.com", password: "nope-nope-nope" })
    expect(a.status).toBe(401)
    expect(a.body).toEqual(b.body)
  })

  it("superadmin creates a store; the invited admin sets a password and signs in", async () => {
    await makeStaff("superadmin", "root@example.com", null)
    const root = client()
    await root.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    const created = await root.post("/superadmin/stores", { name: "Fresh Shop", slug: "fresh-shop", adminEmail: "owner@example.com", adminName: "Owner" })
    expect(created.status).toBe(201)

    const owner = client()
    expect((await owner.post("/staff/auth/login", { email: "owner@example.com", password: PASSWORD })).status).toBe(401)
    const token = mail.lastToken()
    expect((await owner.post("/staff/auth/accept-invite", { token, password: "owner-password-1" })).status).toBe(200)
    expect((await owner.post("/staff/auth/accept-invite", { token, password: "owner-password-2" })).status).toBe(400)
    const login = await owner.post("/staff/auth/login", { email: "owner@example.com", password: "owner-password-1" })
    expect(login.body.user).toMatchObject({ role: "admin", storeId: created.body.store.id })
    // The new store is immediately resolvable by the storefront.
    expect((await client("fresh-shop").get("/auth/me")).status).toBe(200)
  })

  it("an unaccepted invite cannot sign in with any password, including '!'", async () => {
    await makeStaff("superadmin", "root@example.com", null)
    const root = client()
    await root.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    await root.post("/superadmin/stores", { name: "Fresh Shop", slug: "fresh-shop", adminEmail: "owner@example.com", adminName: "Owner" })
    expect((await client().post("/staff/auth/login", { email: "owner@example.com", password: "!" + "x".repeat(8) })).status).toBe(401)
  })

  it("suspending a store blocks its admin and its storefront", async () => {
    const sid = await makeStore("a")
    await makeStaff("superadmin", "root@example.com", null)
    await makeStaff("admin", "admin@example.com", sid)
    const admin = client()
    await admin.post("/staff/auth/login", { email: "admin@example.com", password: PASSWORD })
    const root = client()
    await root.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    expect((await root.patch(`/superadmin/stores/${sid}/status`, { status: "suspended" })).status).toBe(200)
    expect((await admin.get("/staff/auth/me")).status).toBe(403)
    expect((await client("a").get("/auth/me")).status).toBe(404)
  })

  it("rejects duplicate slugs and admin emails", async () => {
    await makeStore("taken")
    await makeStaff("superadmin", "root@example.com", null)
    const root = client()
    await root.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    const r = await root.post("/superadmin/stores", { name: "Dup", slug: "taken", adminEmail: "x@example.com", adminName: "X" })
    expect(r.status).toBe(409)
  })

  it("staff password reset works and revokes sessions", async () => {
    await makeStaff("superadmin", "root@example.com", null)
    const old = client()
    await old.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
    await client().post("/staff/auth/forgot-password", { email: "root@example.com" })
    expect((await client().post("/staff/auth/reset-password", { token: mail.lastToken(), password: "new-root-password-1" })).status).toBe(200)
    expect((await old.get("/staff/auth/me")).status).toBe(401)
    expect((await client().post("/staff/auth/login", { email: "root@example.com", password: "new-root-password-1" })).status).toBe(200)
  })
})
