import { AuthShell } from "@/components/auth/auth-shell"
import { VerifyEmail } from "@/components/auth/forms"
import { STORE_NAME } from "@/lib/api"

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams
  return (
    <AuthShell brand={STORE_NAME} title="Email verification">
      <VerifyEmail token={token} />
    </AuthShell>
  )
}
