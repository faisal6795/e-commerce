"use client"

import { useRouter } from "next/navigation"
import { SORTS, SORT_LABELS, type Sort } from "@ecom/shared"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"

type State = { category?: string; q?: string; sort: Sort; inStock: boolean }

/** Sort and availability. Everything lives in the URL, so views are shareable and back/forward work. */
export function ListingControls({ state }: { state: State }) {
  const router = useRouter()
  const go = (patch: Partial<State>) => {
    const next = { ...state, ...patch }
    const p = new URLSearchParams()
    if (next.category) p.set("category", next.category)
    if (next.q) p.set("q", next.q)
    if (next.sort !== "newest") p.set("sort", next.sort)
    if (next.inStock) p.set("inStock", "1")
    const qs = p.toString()
    router.push(qs ? `/products?${qs}` : "/products")
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center gap-2">
        <Label htmlFor="in-stock" className="text-sm">In stock only</Label>
        <Switch id="in-stock" checked={state.inStock} onCheckedChange={(v: boolean) => go({ inStock: v })} />
      </div>
      <Select value={state.sort} onValueChange={(v) => v && go({ sort: v as Sort })}>
        <SelectTrigger className="w-48" aria-label="Sort products"><SelectValue>{SORT_LABELS[state.sort]}</SelectValue></SelectTrigger>
        <SelectContent>
          <SelectGroup>{SORTS.map((s) => <SelectItem key={s} value={s}>{SORT_LABELS[s]}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
