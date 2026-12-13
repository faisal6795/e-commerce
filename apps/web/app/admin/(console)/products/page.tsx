import type { AdminProductRow } from "@ecom/shared"
import { ProductsTable } from "@/components/admin/products-table"
import { serverApi } from "@/lib/server-api"

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const { data } = await serverApi<{ products: AdminProductRow[] }>("/admin/products")
  return <ProductsTable rows={data?.products ?? []} initialTab={status ?? "all"} />
}
