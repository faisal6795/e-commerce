import Link from "next/link"
import { notFound } from "next/navigation"
import { formatINR, type OrderDetailDto } from "@ecom/shared"
import { OrderStatusBadge, dateFmt } from "@/components/account/status"
import { ProductImage } from "@/components/shop/product-image"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { serverApi } from "@/lib/server-api"

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data } = await serverApi<{ order: OrderDetailDto }>(`/account/orders/${encodeURIComponent(id)}`)
  if (!data) notFound()
  const o = data.order
  const a = o.shippingAddress
  const row = (label: string, value: string) => <div className="flex justify-between text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{value}</dd></div>
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><Link href="/account/orders" className="text-sm text-muted-foreground underline underline-offset-4">All orders</Link><h2 className="text-xl font-semibold">Order #{o.number}</h2><p className="text-sm text-muted-foreground">Placed {dateFmt(o.createdAt)}</p></div>
        <OrderStatusBadge status={o.status} />
      </div>
      {o.trackingNumber && <p className="rounded-lg border p-3 text-sm">Tracking number: <span className="font-medium">{o.trackingNumber}</span></p>}
      <div className="grid gap-6 md:grid-cols-[1fr_20rem]">
        <ul className="flex flex-col divide-y rounded-lg border">
          {o.items.map((i, n) => (
            <li key={n} className="flex gap-4 p-4">
              <div className="size-16 shrink-0 overflow-hidden rounded-md border"><ProductImage imageKey={i.image} alt={i.title} /></div>
              <div className="flex min-w-0 flex-1 justify-between gap-3 text-sm">
                <div className="min-w-0"><p className="font-medium">{i.title}</p>{i.variantTitle !== "Default" && <p className="text-muted-foreground">{i.variantTitle}</p>}<p className="text-muted-foreground">Qty {i.quantity}</p></div>
                <span className="tabular-nums">{formatINR(i.unitPricePaise * i.quantity)}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-4">
          <Card><CardHeader><CardTitle>Summary</CardTitle></CardHeader><CardContent><dl className="flex flex-col gap-2">
            {row("Subtotal", formatINR(o.subtotalPaise))}
            {o.discountPaise > 0 && row("Discount", `-${formatINR(o.discountPaise)}`)}
            {row("Shipping", o.shippingPaise ? formatINR(o.shippingPaise) : "Free")}
            <div className="flex justify-between pt-1 font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatINR(o.totalPaise)}</dd></div>
            <p className="text-xs text-muted-foreground">Includes {formatINR(o.taxPaise)} GST</p>
          </dl></CardContent></Card>
          <Card><CardHeader><CardTitle>Delivered to</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground">{a.fullName}<br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />{a.city}, {a.state} {a.postalCode}<br />{a.phone}</CardContent></Card>
        </div>
      </div>
    </div>
  )
}
