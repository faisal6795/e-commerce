import { notFound } from "next/navigation"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { serverApi } from "@/lib/server-api"

type E = { id: string; action: string; entity: string | null; at: number; actor: string; meta: Record<string, unknown> | null }
export default async function Page() {
  const res = await serverApi<{ entries: E[] }>("/admin/audit")
  if (res.status === 403) notFound()
  const rows = res.data?.entries ?? []
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Activity log</h1>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Changes made in the admin are recorded here.</EmptyDescription></EmptyHeader></Empty> : (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">{rows.map((e) => (
          <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 p-3"><div><span className="font-medium">{e.action}</span>{e.meta && <span className="ml-2 text-muted-foreground">{Object.entries(e.meta).filter(([, v]) => typeof v !== "object").map(([k, v]) => `${k}: ${v}`).join(" · ")}</span>}</div><span className="text-xs text-muted-foreground">{e.actor} · {new Date(e.at).toLocaleString("en-IN")}</span></li>
        ))}</ul>
      )}
    </div>
  )
}
