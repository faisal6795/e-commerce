import type { PriceResult } from "@ecom/shared"
import { formatINR } from "@ecom/shared"

export function OrderSummary({ totals }: { totals: PriceResult }) {
  const row = (label: string, value: string, strong = false) => (
    <div className={strong ? "flex justify-between text-base font-semibold" : "flex justify-between text-sm"}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt><dd className="tabular-nums">{value}</dd>
    </div>
  )
  return (
    <dl className="flex flex-col gap-2">
      {row("Subtotal", formatINR(totals.subtotalPaise))}
      {totals.discountPaise > 0 && row("Discount", `-${formatINR(totals.discountPaise)}`)}
      {row("Shipping", totals.shippingPaise === 0 ? "Free" : formatINR(totals.shippingPaise))}
      <div className="my-1 border-t" />
      {row("Total", formatINR(totals.totalPaise), true)}
      <p className="text-xs text-muted-foreground">Includes {formatINR(totals.taxPaise)} GST</p>
    </dl>
  )
}
