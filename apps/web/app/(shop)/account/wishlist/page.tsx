import Link from "next/link"
import { notFound } from "next/navigation"
import type { ProductCardDto } from "@ecom/shared"
import { ProductGrid } from "@/components/shop/product-card"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { getStoreFlags } from "@/lib/flags"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  if (!(await getStoreFlags()).wishlist) notFound()
  const { data } = await serverApi<{ items: ProductCardDto[] }>("/wishlist")
  const items = data?.items ?? []
  if (!items.length) return <Empty><EmptyHeader><EmptyTitle>Your wishlist is empty</EmptyTitle><EmptyDescription>Tap the heart on a product to save it for later.</EmptyDescription></EmptyHeader><EmptyContent><Button render={<Link href="/products" />} nativeButton={false}>Browse products</Button></EmptyContent></Empty>
  return <ProductGrid items={items} />
}
