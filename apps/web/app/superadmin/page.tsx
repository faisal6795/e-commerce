import { StoresPanel, type StoreRow } from "@/components/superadmin/stores-panel"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ stores: StoreRow[] }>("/superadmin/stores")
  return <StoresPanel stores={data?.stores ?? []} />
}
