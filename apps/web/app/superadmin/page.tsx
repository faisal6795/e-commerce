import { formatINR } from "@ecom/shared"
import { StoresPanel, type StoreRow } from "@/components/superadmin/stores-panel"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { serverApi } from "@/lib/server-api"

type O = { stores: number; suspended: number; admins: number; customers: number; orders: number; revenue: number; refunds: number }

export default async function Page() {
  const [{ data }, ov] = await Promise.all([serverApi<{ stores: StoreRow[] }>("/superadmin/stores"), serverApi<{ overview: O }>("/superadmin/overview")])
  const o = ov.data?.overview
  const stat = (label: string, value: string) => <Card key={label}><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-xl tabular-nums">{value}</CardTitle></CardHeader></Card>
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-6">
      {o && <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{[stat("Stores", `${o.stores}${o.suspended ? ` (${o.suspended} suspended)` : ""}`), stat("Admins", String(o.admins)), stat("Customers", String(o.customers)), stat("Paid orders", String(o.orders)), stat("Revenue", formatINR(o.revenue))]}</div>}
      <StoresPanel stores={data?.stores ?? []} />
    </div>
  )
}
