import Link from "next/link"
import { notFound } from "next/navigation"
import { formatINR } from "@ecom/shared"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { serverApi } from "@/lib/server-api"
import { cn } from "@/lib/utils"

type D = { days: number; revenuePaise: number; orders: number; discountsPaise: number; averageOrderPaise: number; daily: { day: string; revenue: number; orders: number }[]; topProducts: { title: string; units: number; revenue: number }[] }
const RANGES = [7, 30, 90]

export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { days = "30" } = await searchParams
  const res = await serverApi<D>(`/admin/dashboard?days=${encodeURIComponent(days)}`)
  if (res.status === 403) notFound()
  const d = res.data
  if (!d) return null
  const max = Math.max(1, ...d.daily.map((x) => x.revenue))
  const stat = (label: string, value: string) => <Card><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums">{value}</CardTitle></CardHeader></Card>
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold">Sales</h1>
        <nav className="flex gap-1" aria-label="Date range">{RANGES.map((r) => <Link key={r} href={`/admin/dashboard?days=${r}`} aria-current={d.days === r ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm", d.days === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>Last {r} days</Link>)}</nav></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{stat("Revenue", formatINR(d.revenuePaise))}{stat("Orders", String(d.orders))}{stat("Average order", formatINR(d.averageOrderPaise))}{stat("Discounts given", formatINR(d.discountsPaise))}</div>
      {d.orders === 0 ? <Empty><EmptyHeader><EmptyTitle>No sales in this period</EmptyTitle><EmptyDescription>Paid orders will appear here.</EmptyDescription></EmptyHeader></Empty> : (
        <>
          <Card><CardHeader><CardTitle>Revenue by day</CardTitle></CardHeader><CardContent>
            <ul className="flex flex-col gap-2" aria-label="Revenue by day">{d.daily.map((x) => (
              <li key={x.day} className="flex items-center gap-3 text-sm"><span className="w-24 shrink-0 text-muted-foreground tabular-nums">{x.day}</span><span className="h-3 rounded bg-primary" style={{ width: `${Math.max(2, (x.revenue / max) * 100)}%` }} aria-hidden /><span className="ml-auto tabular-nums">{formatINR(x.revenue)}</span></li>
            ))}</ul></CardContent></Card>
          <Card><CardHeader><CardTitle>Top products</CardTitle></CardHeader><CardContent><ol className="flex flex-col divide-y text-sm">{d.topProducts.map((p) => <li key={p.title} className="flex justify-between gap-3 py-2"><span className="truncate">{p.title}</span><span className="shrink-0 tabular-nums text-muted-foreground">{p.units} sold · {formatINR(p.revenue)}</span></li>)}</ol></CardContent></Card>
        </>
      )}
    </div>
  )
}
