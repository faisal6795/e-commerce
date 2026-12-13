"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { StarIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"

type R = { id: string; rating: number; title: string | null; body: string | null; status: string; product_title: string; product_slug: string; author: string; created_at: number }
const TABS = [["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Rejected"]] as const

export function ReviewsPanel({ reviews, status }: { reviews: R[]; status: string }) {
  const router = useRouter()
  async function set(id: string, to: string) { const r = await api(`/admin/reviews/${id}/status`, { body: { status: to } }); if (r.ok) router.refresh(); else toast.error(r.message) }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Reviews</h1>
      <nav className="flex gap-1" aria-label="Review filters">{TABS.map(([k, l]) => <Link key={k} href={`/admin/reviews?status=${k}`} aria-current={status === k ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm", status === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</Link>)}</nav>
      {reviews.length === 0 ? <Empty><EmptyHeader><EmptyTitle>Nothing here</EmptyTitle><EmptyDescription>New customer reviews wait here for your approval.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="flex flex-col divide-y rounded-lg border">{reviews.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="inline-flex" role="img" aria-label={`${r.rating} stars`}>{[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} className={cn("size-4", i <= r.rating ? "fill-current" : "text-muted-foreground")} />)}</span><Badge variant="outline">{r.author}</Badge></div>
            <p><Link href={`/products/${r.product_slug}`} className="font-medium hover:underline">{r.product_title}</Link>{r.title ? ` — ${r.title}` : ""}</p>
            {r.body && <p className="whitespace-pre-line text-muted-foreground">{r.body}</p>}
            <div className="flex gap-2">
              {r.status !== "approved" && <Button size="sm" onClick={() => set(r.id, "approved")}>Approve</Button>}
              {r.status !== "rejected" && <Button size="sm" variant="outline" onClick={() => set(r.id, "rejected")}>Reject</Button>}
            </div>
          </li>
        ))}</ul>
      )}
    </div>
  )
}
