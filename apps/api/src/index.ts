import { Hono } from "hono"
import { hashPassword, verifyPassword } from "./crypto"

export type Env = { DB: D1Database; IMAGES: R2Bucket }

const app = new Hono<{ Bindings: Env }>()

app.get("/health", (c) => c.json({ ok: true }))

// Phase-0 CPU spike only; removed once real auth lands.
app.get("/__spike/pbkdf2", async (c) => {
  const h = await hashPassword("spike-password")
  return c.json({ ok: await verifyPassword("spike-password", h) })
})

export default {
  fetch: app.fetch,
  async scheduled() {
    // Phase 5: expire unpaid orders and release stock.
  },
} satisfies ExportedHandler<Env>
