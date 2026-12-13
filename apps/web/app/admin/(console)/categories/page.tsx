import type { AdminCategoryRow } from "@ecom/shared"
import { CategoriesPanel } from "@/components/admin/categories-panel"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ categories: AdminCategoryRow[] }>("/admin/categories")
  return <CategoriesPanel rows={data?.categories ?? []} />
}
