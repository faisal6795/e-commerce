import Link from "next/link"
import { formatINR } from "@ecom/shared"
import { AdminOrderBadge } from "@/components/admin/order-status"
import { dateFmt } from "@/components/account/status"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { serverApi } from "@/lib/server-api"

type Row = { id: string; number: number; email: string; status: string; totalPaise: number; createdAt: number; itemCount: number; customerName: string }
const FILTERS = [["active", "Open"], ["toship", "To ship"], ["refund", "Refund needed"], ["delivered", "Delivered"], ["all", "All"]] as const

export default async function Page({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string }> }) {
  const { filter = "active", q = "" } = await searchParams
  const { data } = await serverApi<{ orders: Row[] }>(`/admin/orders?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`)
  const orders = data?.orders ?? []
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Orders</h1>
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="Order filters" className="flex flex-wrap gap-1">
          {FILTERS.map(([k, l]) => <Link key={k} href={`/admin/orders?filter=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} aria-current={filter === k ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm", filter === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</Link>)}
        </nav>
        <form className="ml-auto flex gap-2" role="search"><input type="hidden" name="filter" value={filter} /><Input name="q" defaultValue={q} placeholder="Order # or email" aria-label="Search orders" className="w-48" /></form>
      </div>
      {orders.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No orders here</EmptyTitle><EmptyDescription>Orders appear once a customer has paid.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Customer</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell><Link href={`/admin/orders/${o.id}`} className="font-medium hover:underline">#{o.number}</Link><div className="text-xs text-muted-foreground">{dateFmt(o.createdAt)} · {o.itemCount} {o.itemCount === 1 ? "item" : "items"}</div></TableCell>
                  <TableCell><div>{o.customerName}</div><div className="text-xs text-muted-foreground">{o.email}</div></TableCell>
                  <TableCell><AdminOrderBadge status={o.status} needsRefund={o.status === "cancelled" && filter === "refund"} /></TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(o.totalPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
