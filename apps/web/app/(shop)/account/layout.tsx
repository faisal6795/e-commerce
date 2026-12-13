import { AccountNav } from "@/components/account/account-nav"
import { getStoreFlags } from "@/lib/flags"
import { requireCustomerPage } from "@/lib/server-api"

export const dynamic = "force-dynamic"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const [user, flags] = await Promise.all([requireCustomerPage("/account"), getStoreFlags()])
  return (
    <div className="flex flex-col gap-6">
      <div><h1 className="text-2xl font-semibold">My account</h1><p className="text-sm text-muted-foreground">{user.name} · {user.email}</p></div>
      <AccountNav wishlist={flags.wishlist} />
      {children}
    </div>
  )
}
