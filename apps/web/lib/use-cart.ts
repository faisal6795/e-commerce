"use client"

import { useCallback, useEffect, useState } from "react"
import type { CartDto } from "@ecom/shared"
import { api } from "@/lib/api"

const EVENT = "cart:changed"
export const notifyCartChanged = () => window.dispatchEvent(new Event(EVENT))

/** Cart state for client components. Every mutation goes through the API, which re-prices from the database. */
export function useCart() {
  const [cart, setCart] = useState<CartDto | null>(null)
  const refresh = useCallback(async () => {
    const r = await api<CartDto>("/cart")
    if (r.ok) setCart(r.data)
  }, [])
  useEffect(() => {
    void refresh()
    window.addEventListener(EVENT, refresh)
    return () => window.removeEventListener(EVENT, refresh)
  }, [refresh])

  const mutate = useCallback(async (path: string, init: { method: string; body?: unknown }) => {
    const r = await api<CartDto>(path, init)
    if (r.ok) { setCart(r.data); notifyCartChanged() }
    return r
  }, [])
  return {
    cart,
    refresh,
    setQuantity: (variantId: string, quantity: number) => mutate(`/cart/items/${variantId}`, { method: "PATCH", body: { quantity } }),
    remove: (variantId: string) => mutate(`/cart/items/${variantId}`, { method: "DELETE" }),
  }
}
