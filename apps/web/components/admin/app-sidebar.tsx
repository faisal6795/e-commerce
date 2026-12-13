"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { BarChart3Icon, HistoryIcon, LayoutTemplateIcon, UsersIcon, HomeIcon, LogOutIcon, MessageSquareIcon, PackageIcon, SettingsIcon, ShoppingCartIcon, TagIcon, TagsIcon } from "lucide-react"
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar"
import { api } from "@/lib/api"

type Item = { href: string; label: string; icon: typeof HomeIcon; exact?: boolean; flag?: string }
const NAV: Item[] = [
  { href: "/admin", label: "Home", icon: HomeIcon, exact: true },
  { href: "/admin/products", label: "Products", icon: PackageIcon },
  { href: "/admin/categories", label: "Categories", icon: TagsIcon },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCartIcon },
  { href: "/admin/coupons", label: "Coupons", icon: TagIcon, flag: "coupons" },
  { href: "/admin/reviews", label: "Reviews", icon: MessageSquareIcon, flag: "reviews" },
  { href: "/admin/customers", label: "Customers", icon: UsersIcon, flag: "customer_management" },
  { href: "/admin/dashboard", label: "Sales", icon: BarChart3Icon, flag: "sales_dashboard" },
  { href: "/admin/homepage", label: "Homepage", icon: LayoutTemplateIcon, flag: "homepage_builder" },
  { href: "/admin/audit", label: "Activity log", icon: HistoryIcon, flag: "admin_audit_log" },
  { href: "/admin/settings", label: "Settings", icon: SettingsIcon },
]

export function AppSidebar({ storeName, userName, flags }: { storeName: string; userName: string; flags: Record<string, boolean> }) {
  const path = usePathname()
  const router = useRouter()
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar>
      <SidebarHeader className="px-4 py-3"><p className="truncate font-semibold">{storeName}</p><p className="truncate text-xs text-muted-foreground">Store admin</p></SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.filter((n) => !n.flag || flags[n.flag]).map(({ href, label, icon: Icon, exact }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton isActive={exact ? path === href : path.startsWith(href)} render={<Link href={href} onClick={() => setOpenMobile(false)} />}>
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={async () => { await api("/staff/auth/logout", { method: "POST", body: {} }); router.push("/admin/login"); router.refresh() }}>
              <LogOutIcon /><span className="truncate">Sign out ({userName})</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
