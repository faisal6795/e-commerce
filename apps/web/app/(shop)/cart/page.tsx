import type { Metadata } from "next"
import { CartView } from "@/components/shop/cart-view"

export const metadata: Metadata = { title: "Your cart" }
export default function Page() { return <CartView /> }
