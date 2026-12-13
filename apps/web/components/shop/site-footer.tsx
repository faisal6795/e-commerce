import { STORE_NAME } from "@/lib/api"

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t">
      <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:justify-between">
        <span>© {new Date().getFullYear()} {STORE_NAME}</span>
        <span>All prices in INR</span>
      </div>
    </footer>
  )
}
