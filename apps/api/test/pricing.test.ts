import { describe, expect, it } from "vitest"
import { priceCart } from "@ecom/shared"

const base = { flatShippingPaise: 5000, freeShippingOverPaise: 50000 as number | null }

describe("priceCart (prices include GST)", () => {
  it("extracts tax from the price instead of adding it", () => {
    // ₹1,180 @ 18% inclusive => tax ₹180; total stays ₹1,180 + shipping
    const r = priceCart({ ...base, lines: [{ unitPricePaise: 118000, taxBps: 1800, quantity: 1 }] })
    expect(r).toEqual({ subtotalPaise: 118000, discountPaise: 0, shippingPaise: 0, taxPaise: 18000, totalPaise: 118000 })
  })
  it("charges flat shipping under the free threshold and waives it at/over it", () => {
    const l = (p: number) => [{ unitPricePaise: p, taxBps: 0, quantity: 1 }]
    expect(priceCart({ ...base, lines: l(49999) })).toMatchObject({ shippingPaise: 5000, totalPaise: 54999 })
    expect(priceCart({ ...base, lines: l(50000) })).toMatchObject({ shippingPaise: 0, totalPaise: 50000 })
    expect(priceCart({ ...base, freeShippingOverPaise: null, lines: l(900000) }).shippingPaise).toBe(5000)
  })
  it("empty cart costs nothing", () => {
    expect(priceCart({ ...base, lines: [] })).toEqual({ subtotalPaise: 0, discountPaise: 0, shippingPaise: 0, taxPaise: 0, totalPaise: 0 })
  })
  it("handles mixed rates, quantities and rounding in whole paise", () => {
    const r = priceCart({ ...base, lines: [{ unitPricePaise: 9999, taxBps: 1800, quantity: 3 }, { unitPricePaise: 4950, taxBps: 500, quantity: 2 }] })
    expect(r.subtotalPaise).toBe(39897)
    expect(r.taxPaise).toBe(Math.round((29997 * 1800) / 11800) + Math.round((9900 * 500) / 10500))
    expect(Number.isInteger(r.taxPaise) && Number.isInteger(r.totalPaise)).toBe(true)
  })
  it("discount reduces total and tax, never below zero, and can unlock nothing it shouldn't", () => {
    const lines = [{ unitPricePaise: 100000, taxBps: 1800, quantity: 1 }]
    const r = priceCart({ ...base, lines, discountPaise: 20000 })
    expect(r).toMatchObject({ discountPaise: 20000, taxPaise: Math.round((80000 * 1800) / 11800), totalPaise: 80000 })
    expect(priceCart({ ...base, lines, discountPaise: 9_999_999 })).toMatchObject({ discountPaise: 100000, totalPaise: 5000 })
    expect(priceCart({ ...base, lines, discountPaise: -5 }).discountPaise).toBe(0)
    // free-shipping threshold is judged after the discount
    expect(priceCart({ ...base, lines: [{ unitPricePaise: 52000, taxBps: 0, quantity: 1 }], discountPaise: 5000 }).shippingPaise).toBe(5000)
  })
})
