import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"
import { serverApi } from "@/lib/server-api"

type Summary = { toShip: number; refundsNeeded: number; pendingPublish: number; outOfStock: number; storeName: string }

export default async function Page() {
  const { data: s } = await serverApi<Summary>("/admin/summary")
  const rows = [
    { n: s?.toShip ?? 0, label: "orders to ship", hint: "Paid and waiting for you", href: "/admin/orders?filter=toship" },
    { n: s?.refundsNeeded ?? 0, label: "refunds needed", hint: "Payments to return in Razorpay, then mark refunded", href: "/admin/orders?filter=refund", urgent: true },
    { n: s?.pendingPublish ?? 0, label: "unpublished changes", hint: "Saved but not on your store yet", href: "/admin/products?status=pending" },
    { n: s?.outOfStock ?? 0, label: "live products out of stock", hint: "Customers can't buy these", href: "/admin/products" },
  ]
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div><h1 className="text-xl font-semibold">Welcome back</h1><p className="text-sm text-muted-foreground">Here&apos;s what needs your attention.</p></div>
      <ul className="flex flex-col divide-y rounded-lg border">
        {rows.map((r) => (
          <li key={r.label}>
            <Link href={r.href} className="flex items-center justify-between gap-4 p-4 outline-none hover:bg-muted/50 focus-visible:bg-muted">
              <div className="flex items-center gap-4"><span className={`w-10 text-2xl font-semibold tabular-nums ${r.urgent && r.n > 0 ? "text-destructive" : ""}`}>{r.n}</span><div><p className="font-medium">{r.label}</p><p className="text-sm text-muted-foreground">{r.hint}</p></div></div>
              <ArrowRightIcon className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
