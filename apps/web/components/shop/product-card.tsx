import Link from "next/link"
import type { ProductCardDto } from "@ecom/shared"
import { Price } from "./price"
import { ProductImage } from "./product-image"

export function ProductCard({ p }: { p: ProductCardDto }) {
  return (
    <Link href={`/products/${p.slug}`} className="group flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <div className="relative overflow-hidden rounded-lg border bg-muted">
        <ProductImage imageKey={p.image} alt={p.title} className="transition-transform duration-300 group-hover:scale-105" />
        {!p.inStock && <span className="absolute left-2 top-2 rounded-md bg-background px-2 py-1 text-xs font-medium">Out of stock</span>}
      </div>
      <div className="flex flex-col gap-1">
        {p.categoryName && <span className="text-xs text-muted-foreground">{p.categoryName}</span>}
        <h3 className="line-clamp-2 text-sm font-medium">{p.title}</h3>
        <Price pricePaise={p.pricePaise} compareAtPaise={p.compareAtPaise} />
      </div>
    </Link>
  )
}

export function ProductGrid({ items }: { items: ProductCardDto[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
      {items.map((p) => <li key={p.id}><ProductCard p={p} /></li>)}
    </ul>
  )
}
