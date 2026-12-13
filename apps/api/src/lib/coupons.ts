import { formatINR } from "@ecom/shared"

export type CouponRow = { id: string; code: string; type: "percent" | "fixed"; value: number; min_subtotal_paise: number; max_uses: number | null; used_count: number; starts_at: number | null; expires_at: number | null; is_active: number }
export type CouponCheck = { ok: true; coupon: CouponRow; discountPaise: number } | { ok: false; reason: string }

export const normalizeCode = (s: string) => s.trim().toUpperCase()

/** Pure rules. Used by the cart (preview) and again at order creation (authoritative). */
export function checkCoupon(c: CouponRow | null, subtotalPaise: number, now = Date.now()): CouponCheck {
  if (!c || !c.is_active) return { ok: false, reason: "This code isn't valid" }
  if (c.starts_at && now < c.starts_at) return { ok: false, reason: "This code isn't active yet" }
  if (c.expires_at && now > c.expires_at) return { ok: false, reason: "This code has expired" }
  if (c.max_uses !== null && c.used_count >= c.max_uses) return { ok: false, reason: "This code has been fully redeemed" }
  if (subtotalPaise < c.min_subtotal_paise) return { ok: false, reason: `Spend ${formatINR(c.min_subtotal_paise)} or more to use this code` }
  const raw = c.type === "percent" ? Math.floor((subtotalPaise * c.value) / 100) : c.value
  return { ok: true, coupon: c, discountPaise: Math.min(raw, subtotalPaise) }
}

export const findCoupon = (d1: D1Database, storeId: string, code: string) =>
  d1.prepare("SELECT id, code, type, value, min_subtotal_paise, max_uses, used_count, starts_at, expires_at, is_active FROM coupons WHERE store_id = ? AND code = ?").bind(storeId, normalizeCode(code)).first<CouponRow>()
