import Link from "next/link"
import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { STORE_NAME } from "@/lib/api"
import { getCategories } from "@/lib/catalog"
import { AccountLink } from "./account-link"
import { CartLink } from "./cart-link"

export async function SiteHeader() {
  const categories = await getCategories().catch(() => [])
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
        <Link href="/" className="shrink-0 text-lg font-semibold">{STORE_NAME}</Link>
        <form action="/products" role="search" className="ml-auto flex w-full max-w-md items-center gap-2">
          <Input name="q" type="search" placeholder="Search products" aria-label="Search products" />
          <Button type="submit" size="icon" variant="outline" aria-label="Search"><SearchIcon /></Button>
        </form>
        <AccountLink />
        <CartLink />
      </div>
      {categories.length > 0 && (
        <nav aria-label="Categories" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          <Button variant="ghost" size="sm" render={<Link href="/products" />} nativeButton={false}>All products</Button>
          {categories.map((c) => (
            <Button key={c.id} variant="ghost" size="sm" className="shrink-0" render={<Link href={`/products?category=${c.slug}`} />} nativeButton={false}>{c.name}</Button>
          ))}
        </nav>
      )}
    </header>
  )
}
