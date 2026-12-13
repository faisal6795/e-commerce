import { Suspense } from "react"
import { AuthShell } from "@/components/auth/auth-shell"
import { BuyerRegister } from "@/components/auth/forms"
import { STORE_NAME } from "@/lib/api"

export default function Page() {
  return (
    <AuthShell brand={STORE_NAME} title="Create your account" description="Track orders and check out faster with saved addresses.">
      <Suspense><BuyerRegister /></Suspense>
    </AuthShell>
  )
}
