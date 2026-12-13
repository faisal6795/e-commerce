import { AuthShell } from "@/components/auth/auth-shell"
import { ResetPassword } from "@/components/auth/forms"

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams
  return (
    <AuthShell brand="Store administration" title="Choose a new password">
      <ResetPassword endpoint="/staff/auth/reset-password" token={token} doneHref="/admin/login" />
    </AuthShell>
  )
}
