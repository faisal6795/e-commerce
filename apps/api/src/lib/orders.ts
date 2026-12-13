import { formatINR, type AddressInput, type PriceResult } from "@ecom/shared"
import type { CartRow } from "./cart"
import { emails, sendEmail } from "./email"
import type { Env } from "../env"
import { loadFlags } from "./flags"

export const ORDER_TTL_MS = 45 * 60_000 // generous: a slow UPI approval must still find its order alive

export class OutOfStockError extends Error {}

type OrderRow = {
  id: string; store_id: string; number: number; customer_id: string | null; email: string; status: string
  total_paise: number; razorpay_order_id: string | null; razorpay_payment_id: string | null
}

/**
 * Creates a pending order and reserves stock in ONE batch (a transaction). Stock is decremented without a guard on
 * purpose: if any line would go below zero the `stock >= 0` CHECK aborts the entire batch (D1 batches are not
 * conditional, so a guarded UPDATE matching 0 rows would silently create an order with nothing reserved).
 */
export async function createPendingOrder(
  d1: D1Database,
  p: { storeId: string; customerId: string; email: string; rows: CartRow[]; totals: PriceResult; address: AddressInput; coupon?: { id: string; code: string } | null },
) {
  const id = crypto.randomUUID()
  const now = Date.now()
  const t = p.totals
  const stmts = [
    d1.prepare(
      `INSERT INTO orders (id, store_id, number, customer_id, email, status, subtotal_paise, discount_paise, shipping_paise, tax_paise, total_paise, shipping_address, expires_at, created_at, updated_at, coupon_code)
       VALUES (?1, ?2, (SELECT next_number FROM order_counters WHERE store_id = ?2), ?3, ?4, 'pending', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)`,
    ).bind(id, p.storeId, p.customerId, p.email, t.subtotalPaise, t.discountPaise, t.shippingPaise, t.taxPaise, t.totalPaise, JSON.stringify(p.address), now + ORDER_TTL_MS, now, p.coupon?.code ?? null),
    d1.prepare("UPDATE order_counters SET next_number = next_number + 1 WHERE store_id = ?").bind(p.storeId),
    ...p.rows.map((r) =>
      d1
        .prepare("INSERT INTO order_items (id, order_id, variant_id, product_title, variant_title, sku, image_key, unit_price_paise, tax_bps, quantity) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), id, r.variantId, r.title, r.variantTitle, r.sku, r.imageKeys[0] ?? null, r.price, r.taxBps, r.quantity),
    ),
    ...p.rows.map((r) => d1.prepare("UPDATE product_variants SET stock = stock - ?, updated_at = ? WHERE id = ? AND store_id = ?").bind(r.quantity, now, r.variantId, p.storeId)),
    // the coupons_cap trigger aborts this whole batch if the code is already fully used
    ...(p.coupon ? [d1.prepare("UPDATE coupons SET used_count = used_count + 1 WHERE id = ? AND store_id = ?").bind(p.coupon.id, p.storeId)] : []),
  ]
  await d1.batch(stmts)
  const row = await d1.prepare("SELECT number FROM orders WHERE id = ?").bind(id).first<{ number: number }>()
  return { id, number: row!.number }
}

const itemsOf = (d1: D1Database, orderId: string) =>
  d1.prepare("SELECT variant_id, quantity, product_title, variant_title, unit_price_paise FROM order_items WHERE order_id = ?").bind(orderId).all<{ variant_id: string | null; quantity: number; product_title: string; variant_title: string; unit_price_paise: number }>()

/**
 * Cancels a still-pending order and returns its stock. Idempotent and race-safe: each restore only applies while the
 * order is STILL pending, and the status flip is the last statement, so a cron run overlapping a payment (or a second
 * cancel) can never restore twice.
 */
export async function cancelPendingOrder(d1: D1Database, orderId: string): Promise<boolean> {
  const { results } = await itemsOf(d1, orderId)
  const now = Date.now()
  const out = await d1.batch([
    ...results
      .filter((i) => i.variant_id)
      .map((i) =>
        d1
          .prepare("UPDATE product_variants SET stock = stock + ?1, updated_at = ?4 WHERE id = ?2 AND EXISTS (SELECT 1 FROM orders WHERE id = ?3 AND status = 'pending')")
          .bind(i.quantity, i.variant_id, orderId, now),
      ),
    d1
      .prepare("UPDATE coupons SET used_count = used_count - 1 WHERE used_count > 0 AND store_id = (SELECT store_id FROM orders WHERE id = ?1) AND code = (SELECT coupon_code FROM orders WHERE id = ?1) AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'pending')")
      .bind(orderId),
    d1.prepare("UPDATE orders SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(orderId, now),
  ])
  return out[out.length - 1].meta.changes === 1
}

/** Cron: cancel unpaid orders past their expiry and release their stock. */
// Small batch: Workers Free allows ~50 D1 queries per invocation and each order costs two. The cron runs every 10 min.
export async function expireStaleOrders(d1: D1Database, limit = 15) {
  const { results } = await d1.prepare("SELECT id FROM orders WHERE status = 'pending' AND expires_at < ? LIMIT ?").bind(Date.now(), limit).all<{ id: string }>()
  let n = 0
  for (const o of results) if (await cancelPendingOrder(d1, o.id)) n++
  return n
}

export type PayOutcome = "paid" | "already_paid" | "amount_mismatch" | "needs_refund" | "not_payable" | "unknown_order"

/**
 * The ONLY path that marks an order paid (client verify and webhook both end here). Callers must already have
 * established that Razorpay reports the payment as captured.
 */
export async function markPaid(env: Env, p: { razorpayOrderId: string; paymentId: string; amountPaise: number }): Promise<PayOutcome> {
  const d1 = env.DB
  const order = await d1.prepare("SELECT id, store_id, number, customer_id, email, status, total_paise, razorpay_order_id, razorpay_payment_id FROM orders WHERE razorpay_order_id = ?").bind(p.razorpayOrderId).first<OrderRow>()
  if (!order) return "unknown_order"
  if (order.status !== "pending" && order.status !== "cancelled") return order.razorpay_payment_id === p.paymentId || order.status === "paid" ? "already_paid" : "not_payable"
  if (p.amountPaise !== order.total_paise) {
    await audit(d1, order, "payment.amount_mismatch", { paymentId: p.paymentId, paid: p.amountPaise, expected: order.total_paise })
    return "amount_mismatch"
  }

  const now = Date.now()
  if (order.status === "pending") {
    const res = await d1.prepare("UPDATE orders SET status = 'paid', razorpay_payment_id = ?2, paid_at = ?3, updated_at = ?3 WHERE id = ?1 AND status = 'pending'").bind(order.id, p.paymentId, now).run()
    if (res.meta.changes !== 1) return "already_paid"
    await afterPaid(env, order)
    return "paid"
  }

  // The order expired (stock was released) but the money arrived. Claim it, then try to re-reserve.
  const claim = await d1.prepare("UPDATE orders SET status = 'paid', razorpay_payment_id = ?2, paid_at = ?3, updated_at = ?3 WHERE id = ?1 AND status = 'cancelled'").bind(order.id, p.paymentId, now).run()
  if (claim.meta.changes !== 1) return "already_paid"
  const { results } = await itemsOf(d1, order.id)
  try {
    await d1.batch(results.filter((i) => i.variant_id).map((i) => d1.prepare("UPDATE product_variants SET stock = stock - ?, updated_at = ? WHERE id = ?").bind(i.quantity, now, i.variant_id)))
  } catch {
    // Sold out meanwhile: keep the payment id for the refund, put the order back to cancelled and tell the store.
    await d1.prepare("UPDATE orders SET status = 'cancelled', paid_at = NULL, updated_at = ?2 WHERE id = ?1").bind(order.id, Date.now()).run()
    await audit(d1, order, "payment.needs_refund", { paymentId: p.paymentId, amountPaise: p.amountPaise, reason: "order expired and stock is gone" })
    await notifyStoreRefund(env, order, p.paymentId)
    return "needs_refund"
  }
  await afterPaid(env, order)
  return "paid"
}

async function audit(d1: D1Database, o: OrderRow, action: string, meta: object) {
  await d1.prepare("INSERT INTO audit_log (id, store_id, actor_type, actor_id, action, entity, entity_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(), o.store_id, "system", null, action, "order", o.id, JSON.stringify(meta), Date.now()).run()
}

/** Runs once per order, only after the pending→paid transition really happened. */
async function afterPaid(env: Env, o: OrderRow) {
  const d1 = env.DB
  if (o.customer_id) {
    await d1
      .prepare("DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id = ?1 AND store_id = ?2) AND variant_id IN (SELECT variant_id FROM order_items WHERE order_id = ?3)")
      .bind(o.customer_id, o.store_id, o.id)
      .run()
  }
  const [store, items, tot] = await Promise.all([
    d1.prepare("SELECT name FROM stores WHERE id = ?").bind(o.store_id).first<{ name: string }>(),
    itemsOf(d1, o.id),
    d1.prepare("SELECT subtotal_paise, discount_paise, shipping_paise, total_paise, shipping_address FROM orders WHERE id = ?").bind(o.id).first<{ subtotal_paise: number; discount_paise: number; shipping_paise: number; total_paise: number; shipping_address: string }>(),
  ])
  if (!store || !tot) return
  await alertLowStock(env, o, store.name)
  await sendEmail(env, {
    to: o.email,
    ...emails.orderConfirmation(store.name, o.number, items.results.map((i) => ({ title: `${i.product_title}${i.variant_title === "Default" ? "" : ` (${i.variant_title})`}`, qty: i.quantity, line: formatINR(i.unit_price_paise * i.quantity) })), {
      subtotal: formatINR(tot.subtotal_paise), shipping: tot.shipping_paise ? formatINR(tot.shipping_paise) : "Free", total: formatINR(tot.total_paise),
      discount: tot.discount_paise ? formatINR(tot.discount_paise) : null, address: JSON.parse(tot.shipping_address) as AddressInput,
    }),
  })
}

async function notifyStoreRefund(env: Env, o: OrderRow, paymentId: string) {
  const { results } = await env.DB.prepare("SELECT email FROM staff WHERE store_id = ? AND status = 'active'").bind(o.store_id).all<{ email: string }>()
  for (const a of results) await sendEmail(env, { to: a.email, ...emails.refundNeeded(o.number, paymentId) })
}

/**
 * Emails the store admins when THIS order pushed a variant from above its threshold to at/below it (so one email per
 * crossing, no state needed). Stock was already reduced when the order was created.
 */
async function alertLowStock(env: Env, o: OrderRow, storeName: string) {
  if (!(await loadFlags(env.DB, o.store_id)).low_stock_alerts) return
  const { results } = await env.DB.prepare(
    `SELECT p.title, v.sku, v.stock FROM order_items i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
     WHERE i.order_id = ? AND v.stock <= v.low_stock_threshold AND v.stock + i.quantity > v.low_stock_threshold`,
  ).bind(o.id).all<{ title: string; sku: string; stock: number }>()
  if (!results.length) return
  const admins = await env.DB.prepare("SELECT email FROM staff WHERE store_id = ? AND status = 'active'").bind(o.store_id).all<{ email: string }>()
  for (const a of admins.results) await sendEmail(env, { to: a.email, ...emails.lowStock(storeName, results) })
}
