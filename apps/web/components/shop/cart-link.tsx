"use client"

import Link from "next/link"
import { ShoppingBagIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useCart } from "@/lib/use-cart"

export function CartLink() {
  const { cart } = useCart()
  const n = cart?.itemCount ?? 0
  return (
    <Button variant="ghost" size="sm" render={<Link href="/cart" />} nativeButton={false} aria-label={`Cart, ${n} ${n === 1 ? "item" : "items"}`}>
      <ShoppingBagIcon data-icon="inline-start" />
      Cart
      {n > 0 && <Badge variant="secondary">{n}</Badge>}
    </Button>
  )
}
