import { notFound } from "next/navigation"
import { formatINR } from "@ecom/shared"
import { dateFmt } from "@/components/account/status"
import { Badge } from "@/components/ui/badge"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { serverApi } from "@/lib/server-api"

type C = { id: string; name: string; email: string; joinedAt: number; verified: boolean; orders: number; spentPaise: number }
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams
  const res = await serverApi<{ customers: C[] }>(`/admin/customers?q=${encodeURIComponent(q)}`)
  if (res.status === 403) notFound()
  const rows = res.data?.customers ?? []
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-semibold">Customers</h1><form role="search"><Input name="q" defaultValue={q} placeholder="Name or email" aria-label="Search customers" className="w-56" /></form></div>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No customers found</EmptyTitle><EmptyDescription>Customers appear when they create an account.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Customer</TableHead><TableHead>Joined</TableHead><TableHead className="text-right">Orders</TableHead><TableHead className="text-right">Spent</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((c) => <TableRow key={c.id}><TableCell><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">{c.email}{!c.verified && <Badge variant="outline" className="ml-2">Unverified</Badge>}</div></TableCell><TableCell>{dateFmt(c.joinedAt)}</TableCell><TableCell className="text-right tabular-nums">{c.orders}</TableCell><TableCell className="text-right tabular-nums">{formatINR(c.spentPaise)}</TableCell></TableRow>)}</TableBody>
        </Table></div>
      )}
    </div>
  )
}
