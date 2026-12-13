import { notFound } from "next/navigation"
import type { AdminCategoryRow, AdminProductDetail } from "@ecom/shared"
import { ProductEditor } from "@/components/admin/product-editor"
import { getAdminFlags } from "@/lib/flags"
import { serverApi } from "@/lib/server-api"

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [p, cats, flags] = await Promise.all([serverApi<{ product: AdminProductDetail }>(`/admin/products/${encodeURIComponent(id)}`), serverApi<{ categories: AdminCategoryRow[] }>("/admin/categories"), getAdminFlags()])
  if (!p.data) notFound()
  // key: a saved draft gives fresh server data, so the form must remount with it
  return <ProductEditor key={`${p.data.product.id}:${hash(JSON.stringify([p.data.product.status, p.data.product.effective, p.data.product.stock]))}`} product={p.data.product} categories={cats.data?.categories ?? []} defaultTaxBps={1800} variantsOn={flags.product_variants} />
}
