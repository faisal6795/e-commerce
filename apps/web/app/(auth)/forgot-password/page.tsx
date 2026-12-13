import { AuthShell } from "@/components/auth/auth-shell"
import { ForgotPassword } from "@/components/auth/forms"
import { STORE_NAME } from "@/lib/api"

export default function Page() {
  return (
    <AuthShell brand={STORE_NAME} title="Reset your password" description="Enter your email and we'll send you a reset link.">
      <ForgotPassword endpoint="/auth/forgot-password" backHref="/login" />
    </AuthShell>
  )
}
