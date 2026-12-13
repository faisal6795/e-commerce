import Link from "next/link"
import { formatINR, type OrderSummaryDto } from "@ecom/shared"
import { OrderStatusBadge, dateFmt } from "@/components/account/status"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ orders: OrderSummaryDto[] }>("/account/orders")
  const orders = data?.orders ?? []
  if (orders.length === 0) {
    return (
      <Empty>
        <EmptyHeader><EmptyTitle>No orders yet</EmptyTitle><EmptyDescription>When you place an order it will show up here.</EmptyDescription></EmptyHeader>
        <EmptyContent><Button render={<Link href="/products" />} nativeButton={false}>Start shopping</Button></EmptyContent>
      </Empty>
    )
  }
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {orders.map((o) => (
        <li key={o.id}>
          <Link href={`/account/orders/${o.id}`} className="flex flex-col gap-2 p-4 outline-none hover:bg-muted/50 focus-visible:bg-muted sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-medium">Order #{o.number}</span>
              <span className="truncate text-sm text-muted-foreground">{o.firstTitle} · {o.itemCount} {o.itemCount === 1 ? "item" : "items"} · {dateFmt(o.createdAt)}</span>
            </div>
            <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1"><OrderStatusBadge status={o.status} /><span className="text-sm font-medium tabular-nums">{formatINR(o.totalPaise)}</span></div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
