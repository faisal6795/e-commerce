import type { Metadata } from "next"
import Link from "next/link"
import { SORTS, type Sort } from "@ecom/shared"
import { ListingControls } from "@/components/shop/listing-controls"
import { ProductGrid } from "@/components/shop/product-card"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination"
import { STORE_NAME } from "@/lib/api"
import { getCategories, getProducts } from "@/lib/catalog"

type SP = { category?: string; q?: string; sort?: string; page?: string; inStock?: string }

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const { q } = await searchParams
  return { title: q ? `Search: ${q} | ${STORE_NAME}` : `All products | ${STORE_NAME}` }
}

const href = (sp: URLSearchParams, page: number) => {
  const p = new URLSearchParams(sp)
  if (page > 1) p.set("page", String(page)); else p.delete("page")
  const qs = p.toString()
  return qs ? `/products?${qs}` : "/products"
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const sort: Sort = (SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as Sort) : "newest"
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page ?? "1", 10) || 1))
  const q = sp.q?.trim().slice(0, 80) || undefined

  const qs = new URLSearchParams()
  if (sp.category) qs.set("category", sp.category)
  if (q) qs.set("q", q)
  if (sort !== "newest") qs.set("sort", sort)
  if (sp.inStock === "1") qs.set("inStock", "1")
  const [result, categories] = await Promise.all([getProducts(new URLSearchParams([...qs, ["page", String(page)]])), getCategories()])
  const active = categories.find((c) => c.slug === sp.category)
  const title = q ? `Results for “${q}”` : active ? active.name : "All products"

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {result && <p className="text-sm text-muted-foreground">{result.total} {result.total === 1 ? "product" : "products"}</p>}
      </div>

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by category">
          <Button size="sm" variant={active ? "outline" : "default"} className="shrink-0" render={<Link href={href(new URLSearchParams([...qs].filter(([k]) => k !== "category")), 1)} />} nativeButton={false}>All</Button>
          {categories.map((c) => {
            const next = new URLSearchParams([...qs].filter(([k]) => k !== "category")); next.set("category", c.slug)
            return <Button key={c.id} size="sm" variant={active?.slug === c.slug ? "default" : "outline"} className="shrink-0" render={<Link href={href(next, 1)} />} nativeButton={false}>{c.name}</Button>
          })}
        </div>
        <ListingControls state={{ category: sp.category, q, sort, inStock: sp.inStock === "1" }} />
      </div>

      {!result || result.items.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No products found</EmptyTitle>
            <EmptyDescription>{q ? "Try a different search term or remove some filters." : "Nothing here yet. Check back soon."}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button variant="outline" render={<Link href="/products" />} nativeButton={false}>Clear all filters</Button></EmptyContent>
        </Empty>
      ) : (
        <>
          <ProductGrid items={result.items} />
          {result.pages > 1 && (
            <Pagination>
              <PaginationContent>
                {page > 1 && <PaginationItem><PaginationPrevious href={href(qs, page - 1)} /></PaginationItem>}
                {Array.from({ length: result.pages }, (_, i) => i + 1).filter((n) => n === 1 || n === result.pages || Math.abs(n - page) <= 1).map((n) => (
                  <PaginationItem key={n}><PaginationLink href={href(qs, n)} isActive={n === page}>{n}</PaginationLink></PaginationItem>
                ))}
                {page < result.pages && <PaginationItem><PaginationNext href={href(qs, page + 1)} /></PaginationItem>}
              </PaginationContent>
            </Pagination>
          )}
        </>
      )}
    </div>
  )
}
