"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { UserIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

type Me = { user: { name: string } | null }

/** Client-side so every storefront page stays cacheable; the session cookie is read by the API, not the page. */
export function AccountLink() {
  const router = useRouter()
  const [me, setMe] = useState<Me["user"] | undefined>(undefined)
  useEffect(() => { api<Me>("/auth/me").then((r) => setMe(r.ok ? r.data.user : null)) }, [])

  if (me === undefined) return <span className="h-8 w-20" aria-hidden />
  if (!me) return <Button variant="ghost" size="sm" render={<Link href="/login" />} nativeButton={false}><UserIcon data-icon="inline-start" />Sign in</Button>
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="sm" render={<Link href="/account" />} nativeButton={false}><span className="hidden max-w-24 truncate sm:inline">Hi, {me.name.split(" ")[0]}</span><span className="sm:hidden">Account</span></Button>
      <Button variant="ghost" size="sm" onClick={async () => { await api("/auth/logout", { method: "POST", body: {} }); sessionStorage.removeItem("checkout:v1"); setMe(null); router.refresh() }}>Sign out</Button>
    </div>
  )
}
