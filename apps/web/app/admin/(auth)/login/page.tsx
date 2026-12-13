import { AuthShell } from "@/components/auth/auth-shell"
import { StaffLogin } from "@/components/auth/forms"

export default function Page() {
  return (
    <AuthShell brand="Store administration" title="Staff sign in" description="For store admins and platform administrators.">
      <StaffLogin />
    </AuthShell>
  )
}
