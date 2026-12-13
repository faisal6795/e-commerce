import { notFound } from "next/navigation"
import type { HomeConfig } from "@ecom/shared"
import { HomepageEditor } from "@/components/admin/homepage-editor"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const res = await serverApi<{ effective: HomeConfig; hasChanges: boolean }>("/admin/home")
  if (res.status === 403) notFound()
  if (!res.data) return null
  return <HomepageEditor key={JSON.stringify(res.data.effective)} initial={res.data.effective} hasChanges={res.data.hasChanges} />
}
