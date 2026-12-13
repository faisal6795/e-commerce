import type { Metadata } from "next"
import { Confirmation } from "@/components/checkout/confirmation"

export const metadata: Metadata = { title: "Order confirmation" }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Confirmation id={(await params).id} />
}
