import { Badge } from "@/components/ui/badge"

const LABEL: Record<string, string> = { paid: "New", processing: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", refunded: "Refunded" }
export function AdminOrderBadge({ status, needsRefund }: { status: string; needsRefund?: boolean }) {
  if (needsRefund) return <Badge variant="destructive">Refund needed</Badge>
  return <Badge variant={status === "delivered" ? "default" : status === "cancelled" || status === "refunded" ? "outline" : "secondary"}>{LABEL[status] ?? status}</Badge>
}
