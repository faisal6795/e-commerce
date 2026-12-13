import { SiteFooter } from "@/components/shop/site-footer"
import { getHome } from "@/lib/catalog"
import { SiteHeader } from "@/components/shop/site-header"

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const announcement = (await getHome().catch(() => null))?.layout.announcement
  return (
    <div className="flex min-h-svh flex-col">
      {announcement && <p role="status" className="bg-primary px-4 py-2 text-center text-sm text-primary-foreground">{announcement}</p>}
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
      <SiteFooter />
    </div>
  )
}
