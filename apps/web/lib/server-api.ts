import "server-only"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { STORE_SLUG } from "@/lib/api"

const API_URL = process.env.API_URL ?? "http://localhost:8791"

export type StaffUser = { id: string; email: string; name: string; role: "superadmin" | "admin"; storeId: string | null }

/** Server-side call to the API, forwarding the visitor's cookies. */
export async function serverApi<T>(path: string): Promise<{ status: number; data: T | null }> {
  const jar = await cookies()
  const res = await fetch(`${API_URL}${path}`, { headers: { cookie: jar.toString(), "x-store-slug": STORE_SLUG }, cache: "no-store" })
  return { status: res.status, data: res.ok ? ((await res.json()) as T) : null }
}

/** Guards a staff page. Wrong or missing session => login; wrong role => their own home. */
export async function requireStaffPage(role: "superadmin" | "admin"): Promise<StaffUser> {
  const { data } = await serverApi<{ user: StaffUser }>("/staff/auth/me")
  if (!data) redirect("/admin/login")
  if (data.user.role !== role) redirect(data.user.role === "superadmin" ? "/superadmin" : "/admin")
  return data.user
}

/** Guards an account page: signed-out visitors go to login and come back here afterwards. */
export async function requireCustomerPage(next: string) {
  const { data } = await serverApi<{ user: { id: string; name: string; email: string } | null }>("/auth/me")
  if (!data?.user) redirect(`/login?next=${encodeURIComponent(next)}`)
  return data.user
}

/** Guards the store-admin area. Admins always; a superadmin only after choosing a store to manage. */
export async function requireAdminAreaPage() {
  const { data } = await serverApi<{ user: StaffUser; viewingStore: { id: string; name: string } | null }>("/staff/auth/me")
  if (!data) redirect("/admin/login")
  if (data.user.role === "superadmin" && !data.viewingStore) redirect("/superadmin")
  return { user: data.user, viewingStore: data.viewingStore }
}
