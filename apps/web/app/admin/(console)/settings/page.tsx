import { SettingsForm } from "@/components/admin/settings-form"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ settings: Parameters<typeof SettingsForm>[0]["settings"]; canEditFreeShipping: boolean }>("/admin/settings")
  return data ? <SettingsForm settings={data.settings} canEditFreeShipping={data.canEditFreeShipping} /> : null
}
