import { AuthShell } from "@/components/auth/auth-shell"
import { ResetPassword } from "@/components/auth/forms"

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams
  return (
    <AuthShell brand="Store administration" title="Accept your invite" description="Set a password to activate your admin account.">
      <ResetPassword endpoint="/staff/auth/accept-invite" token={token} doneHref="/admin/login" submitLabel="Activate account" />
    </AuthShell>
  )
}
