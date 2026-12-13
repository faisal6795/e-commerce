"use client"

import Link from "next/link"
import { useState } from "react"
import { MinusIcon, PlusIcon, ShoppingBagIcon } from "lucide-react"
import { toast } from "sonner"
import { MAX_LINE_QTY, type VariantDto } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import { notifyCartChanged } from "@/lib/use-cart"
import { Price } from "./price"

export function AddToCart({ variants }: { variants: VariantDto[] }) {
  const [selected, setSelected] = useState(variants[0]?.id ?? "")
  const [qty, setQty] = useState(1)
  const [pending, setPending] = useState(false)
  const v = variants.find((x) => x.id === selected) ?? variants[0]
  if (!v) return null

  async function add() {
    setPending(true)
    const r = await api("/cart/items", { body: { variantId: v.id, quantity: qty } })
    setPending(false)
    if (!r.ok) return void toast.error(r.message)
    notifyCartChanged()
    toast.success("Added to your cart", { action: { label: "View cart", onClick: () => (window.location.href = "/cart") } })
  }

  return (
    <div className="flex flex-col gap-4">
      {variants.length > 1 && <Price pricePaise={v.pricePaise} compareAtPaise={v.compareAtPaise} size="lg" />}
      {variants.length > 1 && (
        <ToggleGroup value={[selected]} onValueChange={(g: string[]) => g[0] && (setSelected(g[0]), setQty(1))} aria-label="Choose an option" variant="outline">
          {variants.map((x) => <ToggleGroupItem key={x.id} value={x.id} disabled={!x.inStock}>{x.title}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-lg border" role="group" aria-label="Quantity">
          <Button variant="ghost" size="icon" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty((q) => q - 1)}><MinusIcon /></Button>
          <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">{qty}</span>
          <Button variant="ghost" size="icon" aria-label="Increase quantity" disabled={qty >= MAX_LINE_QTY} onClick={() => setQty((q) => q + 1)}><PlusIcon /></Button>
        </div>
        <Button size="lg" className="flex-1 sm:flex-none" disabled={!v.inStock || pending} onClick={add}>
          {pending ? <Spinner data-icon="inline-start" /> : <ShoppingBagIcon data-icon="inline-start" />}
          {v.inStock ? "Add to cart" : "Out of stock"}
        </Button>
        <Button variant="link" render={<Link href="/cart" />} nativeButton={false}>View cart</Button>
      </div>
    </div>
  )
}
