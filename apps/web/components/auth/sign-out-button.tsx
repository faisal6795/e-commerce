"use client"

import { useRouter } from "next/navigation"
import { LogOutIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

export function SignOutButton() {
  const router = useRouter()
  return (
    <Button
      variant="outline" size="sm"
      onClick={async () => { await api("/staff/auth/logout", { method: "POST", body: {} }); router.push("/admin/login"); router.refresh() }}
    >
      <LogOutIcon data-icon="inline-start" />
      Sign out
    </Button>
  )
}
