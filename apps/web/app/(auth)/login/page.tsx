import { Suspense } from "react"
import { AuthShell } from "@/components/auth/auth-shell"
import { BuyerLogin } from "@/components/auth/forms"
import { STORE_NAME } from "@/lib/api"

export default function Page() {
  return (
    <AuthShell brand={STORE_NAME} title="Welcome back" description="Sign in to see your orders and saved addresses.">
      <Suspense><BuyerLogin /></Suspense>
    </AuthShell>
  )
}
