import { SignOutButton } from "@/components/auth/sign-out-button"
import type { StaffUser } from "@/lib/server-api"

export function StaffHeader({ user, title }: { user: StaffUser; title: string }) {
  return (
    <header className="flex items-center justify-between gap-4 border-b bg-background px-4 py-3 md:px-6">
      <div className="flex min-w-0 flex-col">
        <h1 className="truncate text-base font-semibold">{title}</h1>
        <p className="truncate text-sm text-muted-foreground">{user.name} · {user.email}</p>
      </div>
      <SignOutButton />
    </header>
  )
}
