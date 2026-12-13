import { ProfileForms } from "@/components/account/profile-forms"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { data } = await serverApi<{ user: { name: string; email: string; phone: string | null; emailVerified: boolean } }>("/account/profile")
  return data ? <ProfileForms user={data.user} /> : null
}
