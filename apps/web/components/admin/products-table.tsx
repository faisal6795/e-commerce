"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { PlusIcon, SearchIcon } from "lucide-react"
import { formatINR, type AdminProductRow } from "@ecom/shared"
import { ProductImage } from "@/components/shop/product-image"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ProductStatusBadge } from "./status-badge"

const TABS = [["all", "All"], ["live", "Live"], ["pending", "Needs publishing"], ["offline", "Offline"]] as const

export function ProductsTable({ rows, initialTab }: { rows: AdminProductRow[]; initialTab: string }) {
  const [tab, setTab] = useState(TABS.some(([k]) => k === initialTab) ? initialTab : "all")
  const [q, setQ] = useState("")
  const shown = useMemo(() => rows.filter((r) => {
    if (q && !`${r.title} ${r.slug}`.toLowerCase().includes(q.toLowerCase())) return false
    if (tab === "live") return r.status === "live" || r.status === "changes"
    if (tab === "pending") return r.hasChanges || r.status === "unpublished"
    if (tab === "offline") return r.status === "offline"
    return true
  }), [rows, tab, q])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Products</h1>
        <Button render={<Link href="/admin/products/new" />} nativeButton={false}><PlusIcon data-icon="inline-start" />Add product</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))}><TabsList>{TABS.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList></Tabs>
        <div className="relative w-full max-w-xs"><SearchIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden /><Input className="pl-8" placeholder="Search products" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {shown.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>{rows.length === 0 ? "No products yet" : "Nothing matches"}</EmptyTitle><EmptyDescription>{rows.length === 0 ? "Add your first product to start selling." : "Try a different filter or search."}</EmptyDescription></EmptyHeader>{rows.length === 0 && <EmptyContent><Button render={<Link href="/admin/products/new" />} nativeButton={false}>Add product</Button></EmptyContent>}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Price</TableHead><TableHead className="text-right">In stock</TableHead></TableRow></TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/admin/products/${r.id}`} className="flex items-center gap-3 hover:underline">
                      <span className="size-10 shrink-0 overflow-hidden rounded-md border"><ProductImage imageKey={r.image} alt="" /></span>
                      <span className="min-w-0"><span className="block truncate font-medium">{r.title}</span><span className="block truncate text-xs text-muted-foreground">/{r.slug}</span></span>
                    </Link>
                  </TableCell>
                  <TableCell><ProductStatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right tabular-nums">{formatINR(r.pricePaise)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.stock}{r.reserved > 0 && <span className="block text-xs text-muted-foreground">{r.reserved} held</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
