import { AuthShell } from "@/components/auth/auth-shell"
import { ResetPassword } from "@/components/auth/forms"
import { STORE_NAME } from "@/lib/api"

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams
  return (
    <AuthShell brand={STORE_NAME} title="Choose a new password" description="You'll be signed out of all other devices.">
      <ResetPassword endpoint="/auth/reset-password" token={token} doneHref="/login" />
    </AuthShell>
  )
}
