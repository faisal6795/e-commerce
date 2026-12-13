import { StaffHeader } from "@/components/staff-header"
import { SuperadminNav } from "@/components/superadmin/nav"
import { requireStaffPage } from "@/lib/server-api"

export const dynamic = "force-dynamic"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireStaffPage("superadmin")
  return (
    <div className="flex min-h-svh flex-col">
      <StaffHeader user={user} title="Platform console" />
      <SuperadminNav />
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </div>
  )
}
