import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { getDb, schema } from "../db"
import type { AppEnv } from "../env"
import { markPaid } from "../lib/orders"
import { verifyWebhookSignature } from "../lib/razorpay"

export const webhooks = new Hono<AppEnv>()

type RzpEvent = { event: string; payload?: { payment?: { entity?: { id: string; order_id?: string; amount: number; status: string } } } }

/** Source of truth for payment state. Reads the RAW body (signature is over exact bytes) before any parsing. */
webhooks.post("/razorpay", async (c) => {
  const raw = await c.req.text()
  if (!(await verifyWebhookSignature(c.env, raw, c.req.header("x-razorpay-signature")))) return c.json({ error: { code: "bad_signature", message: "Invalid signature" } }, 401)

  let evt: RzpEvent
  try {
    evt = JSON.parse(raw)
  } catch {
    return c.json({ error: { code: "bad_payload", message: "Invalid payload" } }, 400)
  }
  const pay = evt.payload?.payment?.entity
  const eventId = c.req.header("x-razorpay-event-id") ?? `${evt.event}:${pay?.id ?? crypto.randomUUID()}`
  const db = getDb(c.env.DB)
  const [seen] = await db.select({ id: schema.paymentEvents.id }).from(schema.paymentEvents).where(eq(schema.paymentEvents.providerEventId, eventId)).limit(1)
  if (seen) return c.json({ ok: true, duplicate: true })

  // markPaid is idempotent, so a retry after a failure here is safe; the event is recorded only after success.
  if ((evt.event === "payment.captured" || evt.event === "order.paid") && pay?.order_id && pay.status === "captured") {
    await markPaid(c.env, { razorpayOrderId: pay.order_id, paymentId: pay.id, amountPaise: pay.amount })
  }
  await db.insert(schema.paymentEvents).values({ providerEventId: eventId, type: evt.event, orderId: pay?.order_id ?? null, payload: raw }).onConflictDoNothing()
  return c.json({ ok: true })
})
