import type { ProductStatus } from "@ecom/shared"
import { Badge } from "@/components/ui/badge"

const MAP: Record<ProductStatus, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  unpublished: { label: "Not published", variant: "outline" },
  live: { label: "Live", variant: "default" },
  changes: { label: "Unpublished changes", variant: "secondary" },
  offline: { label: "Offline", variant: "destructive" },
}
export function ProductStatusBadge({ status }: { status: ProductStatus }) {
  const m = MAP[status]
  return <Badge variant={m.variant}>{m.label}</Badge>
}
