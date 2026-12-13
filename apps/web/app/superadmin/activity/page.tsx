import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { serverApi } from "@/lib/server-api"

type E = { id: string; action: string; at: number; actor: string; store: string; meta: Record<string, unknown> | null }
export default async function Page() {
  const { data } = await serverApi<{ entries: E[] }>("/superadmin/audit")
  const rows = data?.entries ?? []
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <h1 className="text-lg font-semibold">Platform activity</h1>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Changes across all stores are recorded here.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">{rows.map((e) => (
          <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3"><div><span className="font-medium">{e.action}</span><span className="ml-2 text-muted-foreground">{e.store}</span></div><span className="text-xs text-muted-foreground">{e.actor} · {new Date(e.at).toLocaleString("en-IN")}</span></li>
        ))}</ul>
      )}
    </div>
  )
}
