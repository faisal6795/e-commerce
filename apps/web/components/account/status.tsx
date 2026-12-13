import type { OrderStatus } from "@ecom/shared"
import { Badge } from "@/components/ui/badge"

const LABEL: Record<OrderStatus, string> = { pending: "Awaiting payment", paid: "Order placed", processing: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", refunded: "Refunded" }
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge variant={status === "cancelled" || status === "refunded" ? "destructive" : status === "delivered" ? "default" : "secondary"}>{LABEL[status]}</Badge>
}
export const dateFmt = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
