import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Separator } from "@/components/ui/separator"
import { AddToCart } from "@/components/shop/add-to-cart"
import { Price } from "@/components/shop/price"
import { ProductGrid } from "@/components/shop/product-card"
import { ProductImage, mediaUrl } from "@/components/shop/product-image"
import { STORE_NAME } from "@/lib/api"
import { getProduct } from "@/lib/catalog"
import { getStoreFlags } from "@/lib/flags"
import { ReviewsSection } from "@/components/features/reviews-section"
import { WishlistButton } from "@/components/features/wishlist-button"

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getProduct((await params).slug)
  if (!p) return { title: `Not found | ${STORE_NAME}` }
  return { title: `${p.title} | ${STORE_NAME}`, description: p.description.slice(0, 160) || undefined }
}

export default async function ProductPage({ params }: Props) {
  const p = await getProduct((await params).slug)
  if (!p) notFound()
  const flags = await getStoreFlags()
  const def = p.variants.find((v) => v.isDefault) ?? p.variants[0]
  const stock = !p.inStock ? { label: "Out of stock", variant: "destructive" as const } : p.lowStock ? { label: `Only ${p.lowStock} left`, variant: "secondary" as const } : { label: "In stock", variant: "secondary" as const }

  const jsonLd = {
    "@context": "https://schema.org", "@type": "Product", name: p.title, description: p.description || undefined,
    image: p.images.map(mediaUrl),
    offers: { "@type": "Offer", priceCurrency: "INR", price: (p.pricePaise / 100).toFixed(2), availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" },
  }

  return (
    <div className="flex flex-col gap-8">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem><BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink></BreadcrumbItem>
          <BreadcrumbSeparator />
          {p.categorySlug && <><BreadcrumbItem><BreadcrumbLink render={<Link href={`/products?category=${p.categorySlug}`} />}>{p.categoryName}</BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator /></>}
          <BreadcrumbItem><BreadcrumbPage>{p.title}</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-xl border"><ProductImage imageKey={p.images[0] ?? null} alt={p.title} priority /></div>
          {p.images.length > 1 && (
            <ul className="grid grid-cols-4 gap-3">
              {p.images.slice(1, 5).map((k) => <li key={k} className="overflow-hidden rounded-lg border"><ProductImage imageKey={k} alt="" /></li>)}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {p.categoryName && <span className="text-sm text-muted-foreground">{p.categoryName}</span>}
          <h1 className="text-2xl font-semibold md:text-3xl">{p.title}</h1>
          {p.variants.length <= 1 && <Price pricePaise={def.pricePaise} compareAtPaise={def.compareAtPaise} size="lg" />}
          <div><Badge variant={stock.variant}>{stock.label}</Badge></div>
          <AddToCart variants={p.variants} />
          {flags.wishlist && <div><WishlistButton slug={p.slug} /></div>}
          <Separator />
          <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{p.description || "No description yet."}</p>
        </div>
      </div>

      {flags.reviews && <ReviewsSection slug={p.slug} />}

      {p.related.length > 0 && (
        <section aria-labelledby="related" className="flex flex-col gap-4">
          <h2 id="related" className="text-xl font-semibold">You may also like</h2>
          <ProductGrid items={p.related} />
        </section>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </div>
  )
}
