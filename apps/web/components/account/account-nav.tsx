"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const ALL = [["/account/orders", "Orders"], ["/account/addresses", "Addresses"], ["/account/profile", "Profile"]] as const

export function AccountNav({ wishlist }: { wishlist: boolean }) {
  const TABS = wishlist ? [...ALL.slice(0, 2), ["/account/wishlist", "Wishlist"] as const, ALL[2]] : ALL
  const path = usePathname()
  return (
    <nav aria-label="Account" className="flex gap-1 overflow-x-auto border-b">
      {TABS.map(([href, label]) => {
        const active = path.startsWith(href)
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("shrink-0 border-b-2 px-4 py-2 text-sm font-medium", active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</Link>
      })}
    </nav>
  )
}
