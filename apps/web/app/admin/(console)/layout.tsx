import { AppSidebar } from "@/components/admin/app-sidebar"
import { PublishBar } from "@/components/admin/publish-bar"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { getAdminFlags } from "@/lib/flags"
import { requireStaffPage, serverApi } from "@/lib/server-api"

export const dynamic = "force-dynamic"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireStaffPage("admin")
  const [{ data }, flags] = await Promise.all([serverApi<{ storeName: string }>("/admin/summary"), getAdminFlags()])
  return (
    <SidebarProvider>
      <AppSidebar storeName={data?.storeName ?? "Your store"} userName={user.name} flags={flags} />
      <SidebarInset>
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b bg-background px-4 py-2">
          <SidebarTrigger aria-label="Toggle menu" />
          <PublishBar />
        </header>
        <div className="flex-1 p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
