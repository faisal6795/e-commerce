import { formatINR } from "@ecom/shared"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export function Price({ pricePaise, compareAtPaise, size = "md" }: { pricePaise: number; compareAtPaise: number | null; size?: "md" | "lg" }) {
  const onSale = compareAtPaise !== null && compareAtPaise > pricePaise
  const off = onSale ? Math.round((1 - pricePaise / compareAtPaise) * 100) : 0
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={cn("font-semibold", size === "lg" ? "text-2xl" : "text-base")}>{formatINR(pricePaise)}</span>
      {onSale && (
        <>
          <span className="text-sm text-muted-foreground line-through" aria-label={`Was ${formatINR(compareAtPaise)}`}>{formatINR(compareAtPaise)}</span>
          <Badge variant="secondary">{off}% off</Badge>
        </>
      )}
    </div>
  )
}
