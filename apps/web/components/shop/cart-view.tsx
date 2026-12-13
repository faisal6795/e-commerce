"use client"

import Link from "next/link"
import { MinusIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import { formatINR, type CartLineDto } from "@ecom/shared"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useCart } from "@/lib/use-cart"
import { CouponBox } from "@/components/features/coupon-box"
import { OrderSummary } from "./order-summary"
import { ProductImage } from "./product-image"

const NOTE: Record<NonNullable<CartLineDto["issue"]>, string> = {
  unavailable: "No longer available. Remove it to continue.",
  out_of_stock: "Out of stock. Remove it to continue.",
  limited_stock: "Less stock than you requested. Reduce the quantity to continue.",
}

export function CartView() {
  const { cart, setQuantity, remove } = useCart()
  const change = async (p: Promise<{ ok: boolean } & { message?: string }>) => { const r = await p; if (!r.ok && r.message) toast.error(r.message) }

  if (!cart) return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-40" /><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>
  if (cart.lines.length === 0) {
    return (
      <Empty>
        <EmptyHeader><EmptyTitle>Your cart is empty</EmptyTitle><EmptyDescription>Find something you like and it will show up here.</EmptyDescription></EmptyHeader>
        <EmptyContent><Button render={<Link href="/products" />} nativeButton={false}>Start shopping</Button></EmptyContent>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Your cart</h1>
      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <ul className="flex flex-col divide-y rounded-lg border">
          {cart.lines.map((l) => (
            <li key={l.variantId} className="flex gap-4 p-4">
              <Link href={`/products/${l.productSlug}`} className="size-20 shrink-0 overflow-hidden rounded-md border sm:size-24"><ProductImage imageKey={l.image} alt={l.title} /></Link>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/products/${l.productSlug}`} className="line-clamp-2 text-sm font-medium hover:underline">{l.title}</Link>
                    {l.variantTitle !== "Default" && <p className="text-xs text-muted-foreground">{l.variantTitle}</p>}
                  </div>
                  <span className="text-sm font-medium tabular-nums">{formatINR(l.unitPricePaise * l.quantity)}</span>
                </div>
                {l.issue && <Alert variant="destructive"><AlertDescription>{NOTE[l.issue]}</AlertDescription></Alert>}
                <div className="flex items-center justify-between">
                  <div className="flex items-center rounded-lg border" role="group" aria-label={`Quantity of ${l.title}`}>
                    <Button variant="ghost" size="icon-sm" aria-label="Decrease quantity" disabled={l.quantity <= 1} onClick={() => change(setQuantity(l.variantId, l.quantity - 1))}><MinusIcon /></Button>
                    <span className="w-8 text-center text-sm tabular-nums">{l.quantity}</span>
                    <Button variant="ghost" size="icon-sm" aria-label="Increase quantity" disabled={l.quantity >= l.maxQuantity} onClick={() => change(setQuantity(l.variantId, l.quantity + 1))}><PlusIcon /></Button>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => change(remove(l.variantId))}><Trash2Icon data-icon="inline-start" />Remove</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <Card className="h-fit">
          <CardHeader><CardTitle>Order summary</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <CouponBox cart={cart} />
            <OrderSummary totals={cart.totals} />
            <Button size="lg" disabled={cart.hasIssues} render={<Link href="/checkout" />} nativeButton={false}>Checkout</Button>
            {cart.hasIssues && <p className="text-xs text-muted-foreground">Resolve the items above to continue.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
