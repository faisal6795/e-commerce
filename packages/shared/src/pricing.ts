/**
 * The only place money totals are computed. Integer paise throughout.
 * Prices are TAX-INCLUSIVE: GST is extracted from the price (not added on top),
 * so total = subtotal - discount + shipping, and taxPaise is the GST contained in it.
 */
export type PriceLine = { unitPricePaise: number; taxBps: number; quantity: number }
export type PriceInput = {
  lines: PriceLine[]
  discountPaise?: number
  flatShippingPaise: number
  freeShippingOverPaise: number | null
}
export type PriceResult = { subtotalPaise: number; discountPaise: number; shippingPaise: number; taxPaise: number; totalPaise: number }

export const MAX_CART_LINES = 30
export const MAX_LINE_QTY = 10

export function priceCart(input: PriceInput): PriceResult {
  const gross = input.lines.map((l) => l.unitPricePaise * l.quantity)
  const subtotal = gross.reduce((a, b) => a + b, 0)
  const discount = Math.min(Math.max(0, Math.trunc(input.discountPaise ?? 0)), subtotal)

  // Spread the discount over lines (floored, so shares never exceed the discount) before extracting tax.
  let taxPaise = 0
  input.lines.forEach((l, i) => {
    const share = subtotal === 0 ? 0 : Math.floor((discount * gross[i]) / subtotal)
    taxPaise += Math.round(((gross[i] - share) * l.taxBps) / (10_000 + l.taxBps))
  })

  const payable = subtotal - discount
  const free = input.freeShippingOverPaise !== null && payable >= input.freeShippingOverPaise
  const shippingPaise = input.lines.length === 0 || free ? 0 : input.flatShippingPaise
  return { subtotalPaise: subtotal, discountPaise: discount, shippingPaise, taxPaise, totalPaise: payable + shippingPaise }
}

export type CartLineDto = {
  variantId: string
  productSlug: string
  title: string
  variantTitle: string
  image: string | null
  unitPricePaise: number
  quantity: number
  /** Why this line can't be bought right now (removed, sold out, or less stock than requested). */
  issue: null | "unavailable" | "out_of_stock" | "limited_stock"
  maxQuantity: number
}
export type CartDto = {
  lines: CartLineDto[]; totals: PriceResult; itemCount: number; hasIssues: boolean
  /** Applied coupon (only when the coupons feature is on). `couponIssue` explains why a saved code no longer applies. */
  coupon: { code: string; discountPaise: number } | null; couponIssue: string | null
}
