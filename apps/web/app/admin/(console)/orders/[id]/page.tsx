import Link from "next/link"
import { notFound } from "next/navigation"
import { formatINR } from "@ecom/shared"
import { dateFmt } from "@/components/account/status"
import { AdminOrderBadge } from "@/components/admin/order-status"
import { OrderActions } from "@/components/admin/order-actions"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { serverApi } from "@/lib/server-api"

type Order = { id: string; number: number; email: string; status: string; subtotalPaise: number; discountPaise: number; shippingPaise: number; taxPaise: number; totalPaise: number; trackingNumber: string | null; paymentId: string | null; createdAt: number; needsRefund: boolean
  shippingAddress: { fullName: string; phone: string; line1: string; line2?: string; city: string; state: string; postalCode: string }; items: { title: string; variantTitle: string; sku: string; unitPricePaise: number; quantity: number }[] }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { data } = await serverApi<{ order: Order }>(`/admin/orders/${encodeURIComponent((await params).id)}`)
  if (!data) notFound()
  const o = data.order, a = o.shippingAddress
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><Link href="/admin/orders" className="text-sm text-muted-foreground underline underline-offset-4">All orders</Link><h1 className="text-xl font-semibold">Order #{o.number}</h1><p className="text-sm text-muted-foreground">{dateFmt(o.createdAt)} · {o.email}</p></div>
        <AdminOrderBadge status={o.status} needsRefund={o.needsRefund} />
      </div>
      <Card><CardHeader><CardTitle>Update order</CardTitle></CardHeader><CardContent><OrderActions id={o.id} status={o.status} needsRefund={o.needsRefund} />{o.trackingNumber && <p className="mt-3 text-sm">Tracking: <strong>{o.trackingNumber}</strong></p>}</CardContent></Card>
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {o.items.map((i, n) => <li key={n} className="flex justify-between gap-3 p-4"><div><p className="font-medium">{i.title}</p><p className="text-muted-foreground">{i.sku} · Qty {i.quantity}</p></div><span className="tabular-nums">{formatINR(i.unitPricePaise * i.quantity)}</span></li>)}
        </ul>
        <div className="flex flex-col gap-4">
          <Card><CardHeader><CardTitle>Ship to</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground">{a.fullName}<br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />{a.city}, {a.state} {a.postalCode}<br />{a.phone}</CardContent></Card>
          <Card><CardHeader><CardTitle>Payment</CardTitle></CardHeader><CardContent className="flex flex-col gap-1 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{formatINR(o.subtotalPaise)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Shipping</span><span className="tabular-nums">{o.shippingPaise ? formatINR(o.shippingPaise) : "Free"}</span></div>
            <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(o.totalPaise)}</span></div>
            <p className="text-xs text-muted-foreground">Includes {formatINR(o.taxPaise)} GST</p>
            {o.paymentId && <p className="break-all text-xs text-muted-foreground">Razorpay: {o.paymentId}</p>}
          </CardContent></Card>
        </div>
      </div>
    </div>
  )
}
