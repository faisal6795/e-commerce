import { AuthShell } from "@/components/auth/auth-shell"
import { ForgotPassword } from "@/components/auth/forms"

export default function Page() {
  return (
    <AuthShell brand="Store administration" title="Reset your password" description="Enter your work email and we'll send a reset link.">
      <ForgotPassword endpoint="/staff/auth/forgot-password" backHref="/admin/login" />
    </AuthShell>
  )
}
