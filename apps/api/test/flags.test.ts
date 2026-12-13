import { env } from "cloudflare:workers"
import { Hono } from "hono"
import { beforeEach, describe, expect, it } from "vitest"
import { requireStaff, withStore } from "../src/auth/middleware"
import type { AppEnv } from "../src/env"
import { requireFlag } from "../src/lib/flags"
import { client, makeStaff, makeStore, PASSWORD, resetDb } from "./helpers"

// A tiny app with flagged routes, standing in for the real coupon/review routes added in later phases.
const probe = new Hono<AppEnv>()
probe.get("/shop", withStore, requireFlag("coupons"), (c) => c.json({ ok: true }))
probe.get("/admin", requireStaff("admin"), requireFlag("sales_dashboard"), (c) => c.json({ ok: true }))
const hit = (path: string, headers: Record<string, string>) => probe.fetch(new Request(`http://api.test${path}`, { headers }), env)

let storeA: string, storeB: string
beforeEach(async () => {
  await resetDb()
  storeA = await makeStore("a")
  storeB = await makeStore("b")
  await makeStaff("superadmin", "root@example.com", null)
  await makeStaff("admin", "admin-a@example.com", storeA)
})

async function superadmin() {
  const c = client()
  await c.post("/staff/auth/login", { email: "root@example.com", password: PASSWORD })
  return c
}

describe("feature flags", () => {
  it("falls back to registry defaults (everything non-primary is off)", async () => {
    const res = await client("a").get("/flags")
    expect(res.status).toBe(200)
    expect(Object.values(res.body.flags).every((v) => v === false)).toBe(true)
    expect(Object.keys(res.body.flags)).toContain("coupons")
  })

  it("is per store: enabling for A leaves B untouched", async () => {
    const root = await superadmin()
    expect((await root.put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: true })).status).toBe(200)
    expect((await client("a").get("/flags")).body.flags.coupons).toBe(true)
    expect((await client("b").get("/flags")).body.flags.coupons).toBe(false)
  })

  it("enforces on the server: API 403 when off, 200 when on, still 403 for another store", async () => {
    const off = await hit("/shop", { "x-store-slug": "a" })
    expect(off.status).toBe(403)
    expect(((await off.json()) as { error: { code: string } }).error.code).toBe("feature_disabled")

    const root = await superadmin()
    await root.put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: true })
    expect((await hit("/shop", { "x-store-slug": "a" })).status).toBe(200)
    expect((await hit("/shop", { "x-store-slug": "b" })).status).toBe(403)

    // flipping back off takes effect immediately (cache invalidated), not after the TTL
    await root.put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: false })
    expect((await hit("/shop", { "x-store-slug": "a" })).status).toBe(403)
  })

  it("enforces on admin routes using the admin's own store", async () => {
    const admin = client()
    await admin.post("/staff/auth/login", { email: "admin-a@example.com", password: PASSWORD })
    const cookie = [...admin.jar].map(([k, v]) => `${k}=${v}`).join("; ")
    expect((await hit("/admin", { cookie })).status).toBe(403)
    await (await superadmin()).put(`/superadmin/stores/${storeA}/flags/sales_dashboard`, { enabled: true })
    expect((await hit("/admin", { cookie })).status).toBe(200)
    expect((await admin.get("/admin/flags")).body.flags.sales_dashboard).toBe(true)
  })

  it("only the superadmin can change flags", async () => {
    const admin = client()
    await admin.post("/staff/auth/login", { email: "admin-a@example.com", password: PASSWORD })
    expect((await admin.put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: true })).status).toBe(403)
    expect((await client("a").put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: true })).status).toBe(401)
    expect((await client("a").get("/flags")).body.flags.coupons).toBe(false)
  })

  it("rejects unknown flags and non-boolean values, and 404s unknown stores", async () => {
    const root = await superadmin()
    expect((await root.put(`/superadmin/stores/${storeA}/flags/not_a_flag`, { enabled: true })).status).toBe(404)
    expect((await root.put(`/superadmin/stores/${storeA}/flags/coupons`, { enabled: "yes" })).status).toBe(400)
    expect((await root.put(`/superadmin/stores/nope/flags/coupons`, { enabled: true })).status).toBe(404)
  })

  it("lists flags for a store with effective values, and records an audit entry per change", async () => {
    const root = await superadmin()
    await root.put(`/superadmin/stores/${storeA}/flags/reviews`, { enabled: true })
    const list = (await root.get(`/superadmin/stores/${storeA}/flags`)).body.flags as { key: string; enabled: boolean }[]
    expect(list.find((f) => f.key === "reviews")?.enabled).toBe(true)
    expect(list.find((f) => f.key === "coupons")?.enabled).toBe(false)
    const row = await env.DB.prepare("SELECT action, entity_id, store_id FROM audit_log WHERE action = 'flag.set'").first<{ entity_id: string; store_id: string }>()
    expect(row).toMatchObject({ entity_id: "reviews", store_id: storeA })
  })
})
