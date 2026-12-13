import { SELF } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ADDRESS, PASSWORD, adminFor, buyerWithCart, captureEmails, client, enable, makeProduct, makeStaff, makeStore, mockRazorpay, prod, resetDb, variantOf } from "./helpers"

let a: string, b: string
beforeEach(async () => {
  await resetDb()
  a = await makeStore("a")
  b = await makeStore("b")
  await makeStaff("superadmin", "root@example.com", null)
})
afterEach(() => vi.restoreAllMocks())

async function root() {
  const c = client()
  await c.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
  return c
}
const raw = (c: ReturnType<typeof client>, path: string, cookie: string, method = "GET") => SELF.fetch(`http://api.test${path}`, { method, headers: { cookie: `${[...c.jar].map(([k, v]) => `${k}=${v}`).join("; ")}; ${cookie}` } })

describe("managing a store as superadmin", () => {
  it("needs a store to be chosen first; then every admin route acts on that store", async () => {
    const sa = await root()
    expect((await sa.get("/admin/products")).body.error.code).toBe("no_store_selected")
    expect((await sa.post("/superadmin/view-store", { storeId: a })).status).toBe(200)
    const created = await sa.post("/admin/products", prod({ slug: "lamp-one", sku: "L1" }))
    expect(created.status).toBe(201)
    await sa.post(`/admin/products/${created.body.product.id}/publish`)
    expect((await client("a").get("/catalog/products")).body.items).toHaveLength(1)
    expect((await client("b").get("/catalog/products")).body.items).toHaveLength(0)
    expect((await sa.get("/staff/auth/me")).body.viewingStore).toMatchObject({ id: a })
    // switching stores switches the target
    await sa.post("/superadmin/view-store", { storeId: b })
    expect((await sa.get("/admin/products")).body.products).toHaveLength(0)
    await sa.post("/superadmin/exit-store")
    expect((await sa.get("/admin/products")).body.error.code).toBe("no_store_selected")
  })

  it("actions taken are attributed to the superadmin in that store's audit trail", async () => {
    const sa = await root()
    await sa.post("/superadmin/view-store", { storeId: a })
    await sa.post("/admin/categories", { name: "Kitchen", slug: "kitchen", position: 0 })
    await enable(a, "admin_audit_log")
    const entries = (await sa.get("/admin/audit")).body.entries.map((e: { action: string }) => e.action)
    expect(entries).toContain("superadmin.enter_store")
    expect((await sa.get("/superadmin/audit?store=" + a)).body.entries.length).toBeGreaterThan(0)
  })

  it("rejects unknown stores, and the cookie means nothing to admins, buyers or guests", async () => {
    const sa = await root()
    expect((await sa.post("/superadmin/view-store", { storeId: "does-not-exist-xx" })).status).toBe(404)
    const adminA = await adminFor(a)
    const forged = `ecom_view_store=${b}`
    // an admin sending a cookie for store B still only sees store A
    await makeProduct(b, "theirs")
    const r = await raw(adminA, "/admin/products", forged)
    expect(((await r.json()) as { products: unknown[] }).products).toHaveLength(0)
    expect((await raw(client(), "/admin/products", forged)).status).toBe(401)
    const buyer = await buyerWithCart("a", "b@example.com", [])
    expect((await raw(buyer, "/admin/products", forged)).status).toBe(401)
    // and an admin cannot use superadmin routes
    expect((await adminA.post("/superadmin/view-store", { storeId: b })).status).toBe(403)
    expect((await adminA.get("/superadmin/customers")).status).toBe(403)
    // a forged cookie for a store that doesn't exist gives a superadmin nothing
    expect((await raw(sa, "/admin/products", "ecom_view_store=nope")).status).toBe(400)
  })
})

describe("platform views", () => {
  it("customers and orders across stores, filterable by store", async () => {
    mockRazorpay()
    const sa = await root()
    const p = await makeProduct(a, "p", { stock: 5 })
    const buyer = await buyerWithCart("a", "x@example.com", [[await variantOf(p), 1]])
    const o = await buyer.post("/checkout/orders", { address: ADDRESS })
    await env.DB.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").bind(o.body.orderId).run()
    await buyerWithCart("b", "y@example.com", [])
    expect((await sa.get("/superadmin/customers")).body.customers).toHaveLength(2)
    expect((await sa.get(`/superadmin/customers?store=${b}`)).body.customers.map((u: { email: string }) => u.email)).toEqual(["y@example.com"])
    expect((await sa.get("/superadmin/customers?q=x@")).body.customers).toHaveLength(1)
    expect((await sa.get("/superadmin/customers?q=%25")).body.customers).toHaveLength(0)
    expect((await sa.get("/superadmin/orders")).body.orders).toEqual([expect.objectContaining({ storeSlug: "a", status: "paid" })])
    expect((await sa.get(`/superadmin/orders?store=${b}`)).body.orders).toHaveLength(0)
    expect((await sa.get("/superadmin/overview")).body.overview).toMatchObject({ stores: 2, customers: 2, orders: 1 })
  })

  it("blocking a buyer signs them out everywhere and stops login; unblocking restores it", async () => {
    const sa = await root()
    const buyer = await buyerWithCart("a", "x@example.com", [])
    const id = (await sa.get("/superadmin/customers")).body.customers[0].id
    expect((await buyer.get("/auth/me")).body.user).not.toBeNull()
    expect((await sa.patch(`/superadmin/customers/${id}/status`, { status: "blocked" })).status).toBe(200)
    expect((await buyer.get("/auth/me")).body.user).toBeNull()
    expect((await client("a").post("/auth/login", { email: "x@example.com", password: PASSWORD })).status).toBe(403)
    await sa.patch(`/superadmin/customers/${id}/status`, { status: "active" })
    expect((await client("a").post("/auth/login", { email: "x@example.com", password: PASSWORD })).status).toBe(200)
  })

  it("sends an admin a reset link; unknown or non-admin ids are 404", async () => {
    const sa = await root()
    await adminFor(a, "owner@example.com")
    const id = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'owner@example.com'").first<{ id: string }>())!.id
    const mail = captureEmails()
    expect((await sa.post(`/superadmin/admins/${id}/reset-password`)).status).toBe(200)
    expect(mail.lastToken()).toBeTruthy()
    mail.restore()
    expect((await sa.post("/superadmin/admins/nope/reset-password")).status).toBe(404)
    const rootId = (await env.DB.prepare("SELECT id FROM staff WHERE role = 'superadmin'").first<{ id: string }>())!.id
    expect((await sa.post(`/superadmin/admins/${rootId}/reset-password`)).status).toBe(404)
  })
})
