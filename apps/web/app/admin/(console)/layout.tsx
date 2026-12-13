import { AppSidebar } from "@/components/admin/app-sidebar"
import { PublishBar } from "@/components/admin/publish-bar"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { getAdminFlags } from "@/lib/flags"
import { ExitStoreButton } from "@/components/admin/exit-store-button"
import { requireAdminAreaPage, serverApi } from "@/lib/server-api"

export const dynamic = "force-dynamic"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { user, viewingStore } = await requireAdminAreaPage()
  const [{ data }, flags] = await Promise.all([serverApi<{ storeName: string }>("/admin/summary"), getAdminFlags()])
  return (
    <SidebarProvider>
      <AppSidebar storeName={data?.storeName ?? "Your store"} userName={user.name} flags={flags} />
      <SidebarInset>
        {viewingStore && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 bg-primary px-4 py-2 text-sm text-primary-foreground">
            <span>Managing <strong>{viewingStore.name}</strong> as platform admin</span>
            <ExitStoreButton />
          </div>
        )}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b bg-background px-4 py-2">
          <SidebarTrigger aria-label="Toggle menu" />
          <PublishBar />
        </header>
        <div className="flex-1 p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
