"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"

const NEXT: Record<string, { to: string; label: string }[]> = {
  paid: [{ to: "processing", label: "Start processing" }],
  processing: [{ to: "shipped", label: "Mark as shipped" }],
  shipped: [{ to: "delivered", label: "Mark as delivered" }],
}
export function OrderActions({ id, status, needsRefund }: { id: string; status: string; needsRefund: boolean }) {
  const router = useRouter()
  const [tracking, setTracking] = useState("")
  const [busy, setBusy] = useState(false)
  async function go(to: string, confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return
    setBusy(true)
    const r = await api(`/admin/orders/${id}/status`, { body: { status: to, trackingNumber: tracking || undefined } })
    setBusy(false)
    if (!r.ok) return void toast.error(r.message)
    toast.success("Order updated"); router.refresh()
  }
  return (
    <div className="flex flex-col gap-3">
      {status === "processing" && <Field><FieldLabel htmlFor="tracking">Tracking number (required to ship)</FieldLabel><Input id="tracking" value={tracking} onChange={(e) => setTracking(e.target.value)} className="max-w-xs" /></Field>}
      <div className="flex flex-wrap gap-2">
        {(NEXT[status] ?? []).map((n) => <Button key={n.to} disabled={busy} onClick={() => go(n.to)}>{n.label}</Button>)}
        {(status === "paid" || status === "processing") && <Button variant="outline" disabled={busy} onClick={() => go("cancelled", "Cancel this order and put its items back in stock? The customer will need a refund.")}>Cancel order</Button>}
        {(needsRefund || ["paid", "processing", "shipped", "delivered"].includes(status)) && <Button variant="ghost" disabled={busy} onClick={() => go("refunded", "Mark as refunded? Only do this after you have refunded the payment in Razorpay.")}>Mark refunded</Button>}
      </div>
      {needsRefund && <p className="text-sm text-destructive">Money was taken for this order. Refund it in the Razorpay dashboard, then choose “Mark refunded”.</p>}
    </div>
  )
}
