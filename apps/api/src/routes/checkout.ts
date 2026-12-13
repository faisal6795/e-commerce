import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { MAX_SAVED_ADDRESSES, createOrderSchema, verifyPaymentSchema } from "@ecom/shared"
import { requireCustomer, withStore } from "../auth/middleware"
import { getDb, isCheckViolation, isCouponExhausted, schema } from "../db"
import type { AppEnv } from "../env"
import { classify, couponFor, loadCartRows, resolveCart, shippingRules } from "../lib/cart"
import { priceCart } from "@ecom/shared"
import { body, fail } from "../lib/http"
import { cancelPendingOrder, createPendingOrder, markPaid, OutOfStockError } from "../lib/orders"
import { limit } from "../lib/rate-limit"
import { createRazorpayOrder, fetchRazorpayPayment, razorpayConfigured, verifyCheckoutSignature } from "../lib/razorpay"

export const checkout = new Hono<AppEnv>()
checkout.use("*", withStore, requireCustomer)

/** Step "Pay": needs a signed-in buyer (the login gate). Creates the pending order, reserves stock, opens a Razorpay order. */
checkout.post("/orders", body(createOrderSchema), async (c) => {
  const store = c.get("store")
  const customer = c.get("customer")
  if (!razorpayConfigured(c.env)) return fail(c, 503, "payments_not_configured", "Payments are not available right now")
  const limited = await limit(c, `order:${customer.id}`, 20, 3600_000)
  if (limited) return limited

  const cartId = await resolveCart(c, false)
  const rows = cartId ? await loadCartRows(c, cartId) : []
  if (rows.length === 0) return fail(c, 409, "empty_cart", "Your cart is empty")
  if (rows.some((r) => classify(r) !== null)) return fail(c, 409, "cart_issues", "Some items in your cart changed. Please review your cart.")

  const subtotal = rows.reduce((n, r) => n + r.price * r.quantity, 0)
  const { applied, issue } = await couponFor(c, cartId!, subtotal)
  if (issue) return fail(c, 409, "coupon_invalid", issue)
  const totals = priceCart({
    discountPaise: applied?.discountPaise ?? 0,
    lines: rows.map((r) => ({ unitPricePaise: r.price, taxBps: r.taxBps, quantity: r.quantity })),
    ...(await shippingRules(c)),
  })
  if (totals.totalPaise < 100) return fail(c, 409, "amount_too_small", "The order total is below the minimum payable amount")

  const { address, saveAddress } = c.req.valid("json")
  const db = getDb(c.env.DB)

  // A buyer re-clicking Pay must not keep stacking reservations: release their older unpaid orders first.
  const stale = await db.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.storeId, store.id), eq(schema.orders.customerId, customer.id), eq(schema.orders.status, "pending")))
  for (const o of stale) await cancelPendingOrder(c.env.DB, o.id)

  let order: { id: string; number: number }
  try {
    order = await createPendingOrder(c.env.DB, { storeId: store.id, customerId: customer.id, email: customer.email, rows, totals, address, coupon: applied ? { id: applied.coupon.id, code: applied.coupon.code } : null })
  } catch (e) {
    if (isCouponExhausted(e)) return fail(c, 409, "coupon_invalid", "That code was just fully redeemed")
    if (isCheckViolation(e) || e instanceof OutOfStockError) return fail(c, 409, "out_of_stock", "Sorry, an item just sold out. Please review your cart.")
    throw e
  }

  let rzp
  try {
    rzp = await createRazorpayOrder(c.env, totals.totalPaise, `${store.slug}-${order.number}`)
    await db.update(schema.orders).set({ razorpayOrderId: rzp.id, updatedAt: Date.now() }).where(eq(schema.orders.id, order.id))
  } catch (e) {
    console.error("[checkout] razorpay order failed", (e as Error).message)
    await cancelPendingOrder(c.env.DB, order.id) // give the stock back
    return fail(c, 502, "payment_provider_error", "We couldn't start the payment. Please try again.")
  }

  if (saveAddress) {
    const have = await db.select({ line1: schema.addresses.line1, postalCode: schema.addresses.postalCode }).from(schema.addresses).where(and(eq(schema.addresses.storeId, store.id), eq(schema.addresses.customerId, customer.id)))
    const dup = have.some((a) => a.line1 === address.line1 && a.postalCode === address.postalCode)
    if (!dup && have.length < MAX_SAVED_ADDRESSES) await db.insert(schema.addresses).values({ storeId: store.id, customerId: customer.id, ...address, isDefault: have.length === 0 })
  }
  return c.json({ orderId: order.id, number: order.number, razorpayOrderId: rzp.id, keyId: c.env.RAZORPAY_KEY_ID, amountPaise: totals.totalPaise, currency: "INR", email: customer.email, name: address.fullName, phone: address.phone }, 201)
})

async function ownOrder(c: Parameters<typeof requireCustomer>[0], id: string) {
  const [o] = await getDb(c.env.DB)
    .select()
    .from(schema.orders)
    .where(and(eq(schema.orders.id, id), eq(schema.orders.storeId, c.get("store").id), eq(schema.orders.customerId, c.get("customer").id)))
    .limit(1)
  return o ?? null
}

const view = (o: typeof schema.orders.$inferSelect) => ({
  id: o.id, number: o.number, status: o.status, totalPaise: o.totalPaise, subtotalPaise: o.subtotalPaise, shippingPaise: o.shippingPaise,
  discountPaise: o.discountPaise, taxPaise: o.taxPaise, createdAt: o.createdAt, shippingAddress: o.shippingAddress,
})

/** Polled by the confirmation page: the webhook may land before or after the browser returns. */
checkout.get("/orders/:id", async (c) => {
  const o = await ownOrder(c, c.req.param("id"))
  if (!o) return fail(c, 404, "not_found", "Order not found")
  return c.json({ order: view(o) })
})

/**
 * Browser callback after Razorpay Checkout. We never trust the browser: the signature must verify AND Razorpay itself
 * must report the payment as captured for this order and amount. Otherwise the webhook decides.
 */
checkout.post("/orders/:id/verify", body(verifyPaymentSchema), async (c) => {
  const o = await ownOrder(c, c.req.param("id"))
  if (!o || !o.razorpayOrderId) return fail(c, 404, "not_found", "Order not found")
  const p = c.req.valid("json")
  if (p.razorpay_order_id !== o.razorpayOrderId || !(await verifyCheckoutSignature(c.env, p.razorpay_order_id, p.razorpay_payment_id, p.razorpay_signature))) {
    return fail(c, 400, "bad_signature", "Payment could not be verified")
  }
  let payment
  try {
    payment = await fetchRazorpayPayment(c.env, p.razorpay_payment_id)
  } catch {
    return c.json({ status: "pending" }, 202) // can't confirm right now; the webhook will
  }
  if (payment.order_id !== o.razorpayOrderId || payment.status !== "captured") return c.json({ status: "pending" }, 202)
  const outcome = await markPaid(c.env, { razorpayOrderId: o.razorpayOrderId, paymentId: payment.id, amountPaise: payment.amount })
  if (outcome === "needs_refund" || outcome === "amount_mismatch") return fail(c, 409, "payment_problem", "There was a problem with your payment. We will contact you.")
  return c.json({ status: "paid", orderId: o.id })
})
