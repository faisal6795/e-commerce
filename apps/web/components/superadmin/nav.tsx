"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const TABS = [["/superadmin", "Stores", true], ["/superadmin/customers", "Customers", false], ["/superadmin/orders", "Orders", false], ["/superadmin/activity", "Activity", false]] as const

export function SuperadminNav() {
  const path = usePathname()
  return (
    <nav aria-label="Platform" className="flex gap-1 overflow-x-auto border-b px-4 md:px-6">
      {TABS.map(([href, label, exact]) => {
        const active = exact ? path === href : path.startsWith(href)
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("shrink-0 border-b-2 px-4 py-2 text-sm font-medium", active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</Link>
      })}
    </nav>
  )
}
