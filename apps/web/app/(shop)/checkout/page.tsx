import type { Metadata } from "next"
import { CheckoutFlow } from "@/components/checkout/checkout-flow"

export const metadata: Metadata = { title: "Checkout" }
export default function Page() { return <CheckoutFlow /> }
