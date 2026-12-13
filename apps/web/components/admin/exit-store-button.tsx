"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

export function ExitStoreButton() {
  const router = useRouter()
  return <Button size="sm" variant="secondary" onClick={async () => { await api("/superadmin/exit-store", { body: {} }); router.push("/superadmin"); router.refresh() }}>Back to platform</Button>
}
