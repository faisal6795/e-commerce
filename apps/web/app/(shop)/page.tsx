import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"
import { ProductGrid } from "@/components/shop/product-card"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { getHome } from "@/lib/catalog"

export default async function HomePage() {
  const home = await getHome()
  if (!home || (home.newest.length === 0 && home.categories.length === 0)) {
    return <Empty><EmptyHeader><EmptyTitle>Our shelves are being stocked</EmptyTitle><EmptyDescription>Check back soon for new products.</EmptyDescription></EmptyHeader></Empty>
  }
  const { categories, featured, newest, layout } = home
  const sections = {
    categories: categories.length > 0 && (
      <section key="categories" aria-labelledby="cats" className="flex flex-col gap-4">
        <h2 id="cats" className="text-xl font-semibold">Shop by category</h2>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          {categories.map((c) => (
            <li key={c.id}>
              <Link href={`/products?category=${c.slug}`} className="block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                <Card className="h-full transition-colors hover:bg-muted/60"><CardHeader><CardTitle>{c.name}</CardTitle><CardDescription>{c.productCount} {c.productCount === 1 ? "product" : "products"}</CardDescription></CardHeader></Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    ),
    featured: featured.length > 0 && (
      <section key="featured" aria-labelledby="featured" className="flex flex-col gap-4"><h2 id="featured" className="text-xl font-semibold">Featured</h2><ProductGrid items={featured} /></section>
    ),
    new: (
      <section key="new" aria-labelledby="new" className="flex flex-col gap-4">
        <div className="flex items-end justify-between"><h2 id="new" className="text-xl font-semibold">New arrivals</h2><Button variant="link" render={<Link href="/products" />} nativeButton={false}>View all</Button></div>
        <ProductGrid items={newest} />
      </section>
    ),
  }
  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col items-start gap-4 rounded-xl bg-muted px-6 py-12 md:px-12 md:py-16">
        <h1 className="max-w-xl text-3xl font-semibold tracking-tight md:text-5xl">{layout.hero.title}</h1>
        {layout.hero.subtitle && <p className="max-w-lg text-muted-foreground">{layout.hero.subtitle}</p>}
        <Button size="lg" render={<Link href={layout.hero.ctaHref} />} nativeButton={false}>{layout.hero.ctaLabel}<ArrowRightIcon data-icon="inline-end" /></Button>
      </section>
      {layout.sections.filter((s) => s.visible).map((s) => sections[s.type])}
    </div>
  )
}
