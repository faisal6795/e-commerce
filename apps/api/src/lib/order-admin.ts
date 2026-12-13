type Status = "processing" | "shipped" | "delivered" | "cancelled" | "refunded"
type Err = { status: 400 | 404 | 409; code: string; message: string }

/** from -> allowed next states. Anything else is refused. */
const FLOW: Record<string, Status[]> = {
  paid: ["processing", "cancelled", "refunded"],
  processing: ["shipped", "cancelled", "refunded"],
  shipped: ["delivered", "refunded"],
  delivered: ["refunded"],
  cancelled: ["refunded"], // a cancelled order that took money is refunded manually, then marked here
}

/**
 * Every change is conditional on the status the admin saw (`WHERE status = expected`), so two admins (or a double click)
 * can't both apply. Cancelling a paid order puts its stock back exactly once, using the same guard pattern as expiry.
 */
export async function transitionOrder(d1: D1Database, storeId: string, orderId: string, to: Status, tracking?: string): Promise<{ status: Status; error?: undefined } | { error: Err; status?: undefined }> {
  const o = await d1.prepare("SELECT status, razorpay_payment_id FROM orders WHERE id = ? AND store_id = ?").bind(orderId, storeId).first<{ status: string; razorpay_payment_id: string | null }>()
  if (!o || o.status === "pending") return { error: { status: 404, code: "not_found", message: "Order not found" } }
  if (!FLOW[o.status]?.includes(to)) return { error: { status: 409, code: "bad_transition", message: `An order that is ${o.status} can't be changed to ${to}` } }
  if (o.status === "cancelled" && !o.razorpay_payment_id) return { error: { status: 409, code: "bad_transition", message: "Nothing was paid on this order, so there is nothing to refund" } }
  if (to === "shipped" && !tracking) return { error: { status: 400, code: "tracking_required", message: "Enter a tracking number to mark the order as shipped" } }
  const now = Date.now()
  const from = o.status

  const stmts: D1PreparedStatement[] = []
  if (to === "cancelled") {
    const { results } = await d1.prepare("SELECT variant_id, quantity FROM order_items WHERE order_id = ?").bind(orderId).all<{ variant_id: string | null; quantity: number }>()
    for (const i of results.filter((x) => x.variant_id)) {
      stmts.push(d1.prepare("UPDATE product_variants SET stock = stock + ?1, updated_at = ?4 WHERE id = ?2 AND EXISTS (SELECT 1 FROM orders WHERE id = ?3 AND status = ?5)").bind(i.quantity, i.variant_id, orderId, now, from))
    }
  }
  if (to === "cancelled") {
    stmts.push(
      d1
        .prepare("UPDATE coupons SET used_count = used_count - 1 WHERE used_count > 0 AND store_id = ?2 AND code = (SELECT coupon_code FROM orders WHERE id = ?1) AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = ?3)")
        .bind(orderId, storeId, from),
    )
  }
  stmts.push(
    d1.prepare("UPDATE orders SET status = ?1, tracking_number = COALESCE(?2, tracking_number), updated_at = ?3 WHERE id = ?4 AND store_id = ?5 AND status = ?6").bind(to, tracking ?? null, now, orderId, storeId, from),
  )
  const out = await d1.batch(stmts)
  if (out[out.length - 1].meta.changes !== 1) return { error: { status: 409, code: "changed", message: "This order was just updated by someone else. Refresh and try again." } }
  return { status: to }
}
