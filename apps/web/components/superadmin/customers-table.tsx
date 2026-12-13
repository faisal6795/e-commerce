"use client"

import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { dateFmt } from "@/components/account/status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"

export type CustomerRow = { id: string; name: string; email: string; status: "active" | "blocked"; joinedAt: number; storeName: string; orders: number }

export function CustomersTable({ rows }: { rows: CustomerRow[] }) {
  const router = useRouter()
  async function toggle(c: CustomerRow) {
    const to = c.status === "active" ? "blocked" : "active"
    if (to === "blocked" && !confirm(`Block ${c.email}? They will be signed out and unable to log in.`)) return
    const r = await api(`/superadmin/customers/${c.id}/status`, { method: "PATCH", body: { status: to } })
    if (r.ok) { toast.success(to === "blocked" ? "Customer blocked" : "Customer unblocked"); router.refresh() } else toast.error(r.message)
  }
  return (
    <div className="overflow-x-auto rounded-lg border"><Table>
      <TableHeader><TableRow><TableHead>Customer</TableHead><TableHead>Store</TableHead><TableHead>Joined</TableHead><TableHead className="text-right">Orders</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((c) => (
        <TableRow key={c.id}>
          <TableCell><div className="font-medium">{c.name}{c.status === "blocked" && <Badge variant="destructive" className="ml-2">Blocked</Badge>}</div><div className="text-xs text-muted-foreground">{c.email}</div></TableCell>
          <TableCell>{c.storeName}</TableCell><TableCell>{dateFmt(c.joinedAt)}</TableCell><TableCell className="text-right tabular-nums">{c.orders}</TableCell>
          <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => toggle(c)}>{c.status === "active" ? "Block" : "Unblock"}</Button></TableCell>
        </TableRow>
      ))}</TableBody>
    </Table></div>
  )
}
