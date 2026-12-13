import type { AdminCategoryRow } from "@ecom/shared"
import { ProductEditor } from "@/components/admin/product-editor"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const [cats, settings] = await Promise.all([serverApi<{ categories: AdminCategoryRow[] }>("/admin/categories"), serverApi<{ settings: { defaultTaxBps: number } }>("/admin/settings")])
  return <ProductEditor product={null} categories={cats.data?.categories ?? []} defaultTaxBps={settings.data?.settings.defaultTaxBps ?? 1800} />
}
