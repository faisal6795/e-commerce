import { CustomersTable, type CustomerRow } from "@/components/superadmin/customers-table"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { serverApi } from "@/lib/server-api"

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams
  const { data } = await serverApi<{ customers: CustomerRow[] }>(`/superadmin/customers?q=${encodeURIComponent(q)}`)
  const rows = data?.customers ?? []
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-lg font-semibold">Customers</h1><form role="search"><Input name="q" defaultValue={q} placeholder="Name or email" aria-label="Search customers" className="w-56" /></form></div>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No customers found</EmptyTitle><EmptyDescription>Try a different search.</EmptyDescription></EmptyHeader></Empty> : <CustomersTable rows={rows} />}
    </div>
  )
}
