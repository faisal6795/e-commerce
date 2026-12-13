"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { CheckCircle2Icon, CircleAlertIcon } from "lucide-react"
import { formatINR } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"

type Order = { id: string; number: number; status: string; totalPaise: number }

/** The webhook is the source of truth and may land after the browser returns (esp. UPI on mobile), so poll. */
export function Confirmation({ id }: { id: string }) {
  const router = useRouter()
  const [order, setOrder] = useState<Order | null>(null)
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    let stop = false
    ;(async () => {
      for (let i = 0; i < 30 && !stop; i++) {
        const r = await api<{ order: Order }>(`/checkout/orders/${id}`)
        if (!r.ok) { if (r.status === 401) router.replace(`/login?next=/checkout/confirmation/${id}`); else if (r.status === 404) setGaveUp(true); return }
        setOrder(r.data.order)
        if (r.data.order.status !== "pending") return
        await new Promise((res) => setTimeout(res, 2000))
      }
      if (!stop) setGaveUp(true)
    })()
    return () => { stop = true }
  }, [id, router])

  const paid = order && !["pending", "cancelled"].includes(order.status)
  return (
    <div className="mx-auto max-w-lg">
      <Card>
        <CardHeader className="items-center text-center">
          {paid ? <CheckCircle2Icon className="size-10 text-primary" /> : order?.status === "cancelled" || gaveUp ? <CircleAlertIcon className="size-10 text-destructive" /> : <Spinner className="size-8" />}
          <CardTitle className="text-xl">{paid ? "Thank you! Your order is confirmed" : order?.status === "cancelled" ? "This order was not completed" : gaveUp ? "We're still confirming your payment" : "Confirming your payment…"}</CardTitle>
          <CardDescription>
            {paid && order && <>Order #{order.number} · {formatINR(order.totalPaise)}. A confirmation email is on its way.</>}
            {order?.status === "cancelled" && "No payment was taken. If money was deducted it will be refunded automatically. You can try checking out again."}
            {!paid && order?.status !== "cancelled" && (gaveUp ? "This can take a few minutes. Don't pay again; we'll email you as soon as it's confirmed." : "Please don't close this page.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center gap-3"><Button render={<Link href="/products" />} nativeButton={false}>Continue shopping</Button></CardContent>
      </Card>
    </div>
  )
}
