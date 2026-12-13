import { StaffHeader } from "@/components/staff-header"
import { requireStaffPage } from "@/lib/server-api"

export const dynamic = "force-dynamic"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireStaffPage("admin")
  return (
    <div className="flex min-h-svh flex-col">
      <StaffHeader user={user} title="Store admin" />
      <main className="flex-1 p-4 md:p-6">{children}</main>
    </div>
  )
}
