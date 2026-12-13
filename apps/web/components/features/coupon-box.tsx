"use client"

import { useEffect, useState } from "react"
import { TagIcon, XIcon } from "lucide-react"
import { toast } from "sonner"
import type { CartDto } from "@ecom/shared"
import { formatINR } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { notifyCartChanged } from "@/lib/use-cart"

export function CouponBox({ cart }: { cart: CartDto }) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [on, setOn] = useState(false)
  useEffect(() => { api<{ flags: { coupons: boolean } }>("/flags").then((r) => setOn(r.ok && r.data.flags.coupons)) }, [])
  if (!on) return null
  async function apply() {
    if (!code.trim()) return
    setBusy(true)
    const r = await api<CartDto>("/cart/coupon", { body: { code } })
    setBusy(false)
    if (!r.ok) return void toast.error(r.message)
    setCode(""); notifyCartChanged(); toast.success("Code applied")
  }
  if (cart.coupon) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
        <span className="flex items-center gap-2"><TagIcon className="size-4" aria-hidden /><strong>{cart.coupon.code}</strong> saves {formatINR(cart.coupon.discountPaise)}</span>
        <Button variant="ghost" size="icon-sm" aria-label="Remove code" onClick={async () => { await api("/cart/coupon", { method: "DELETE" }); notifyCartChanged() }}><XIcon /></Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {cart.couponIssue && <p role="alert" className="text-sm text-destructive">{cart.couponIssue}. It was removed from your total.</p>}
      <div className="flex gap-2">
        <Input aria-label="Discount code" placeholder="Discount code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && apply()} />
        <Button variant="outline" disabled={busy} onClick={apply}>Apply</Button>
      </div>
    </div>
  )
}
