import Link from "next/link"
import { formatINR } from "@ecom/shared"
import { dateFmt } from "@/components/account/status"
import { AdminOrderBadge } from "@/components/admin/order-status"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { serverApi } from "@/lib/server-api"
import { cn } from "@/lib/utils"

type O = { id: string; number: number; email: string; status: string; totalPaise: number; createdAt: number; storeName: string; needsRefund: boolean }
const FILTERS = [["", "All"], ["paid", "New"], ["shipped", "Shipped"], ["refund", "Refund needed"]] as const

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "" } = await searchParams
  const { data } = await serverApi<{ orders: O[] }>(`/superadmin/orders?status=${encodeURIComponent(status)}`)
  const rows = data?.orders ?? []
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <h1 className="text-lg font-semibold">Orders across all stores</h1>
      <nav className="flex flex-wrap gap-1" aria-label="Order filters">{FILTERS.map(([k, l]) => <Link key={k} href={k ? `/superadmin/orders?status=${k}` : "/superadmin/orders"} aria-current={status === k ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm", status === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</Link>)}</nav>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No orders</EmptyTitle><EmptyDescription>Nothing matches this filter.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Store</TableHead><TableHead>Customer</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((o) => <TableRow key={o.id}><TableCell><span className="font-medium">#{o.number}</span><div className="text-xs text-muted-foreground">{dateFmt(o.createdAt)}</div></TableCell><TableCell>{o.storeName}</TableCell><TableCell>{o.email}</TableCell><TableCell><AdminOrderBadge status={o.status} needsRefund={o.needsRefund} /></TableCell><TableCell className="text-right tabular-nums">{formatINR(o.totalPaise)}</TableCell></TableRow>)}</TableBody>
        </Table></div>
      )}
    </div>
  )
}
