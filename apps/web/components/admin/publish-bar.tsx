"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { RocketIcon } from "lucide-react"
import { toast } from "sonner"
import type { PublishResult } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/lib/api"

type Item = { kind: "product" | "category" | "home"; id: string; title: string; isNew: boolean; fields: string[] }
const EVENT = "admin:changed"
export const notifyAdminChanged = () => window.dispatchEvent(new Event(EVENT))

/** Always-visible "Publish (N)" with a preview of exactly what will go live. */
export function PublishBar() {
  const router = useRouter()
  const [items, setItems] = useState<Item[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await api<{ items: Item[] }>("/admin/pending"); if (r.ok) setItems(r.data.items) }, [])
  useEffect(() => { void load(); window.addEventListener(EVENT, load); return () => window.removeEventListener(EVENT, load) }, [load])

  async function publish() {
    setBusy(true)
    const r = await api<PublishResult>("/admin/publish", { body: {} })
    setBusy(false)
    if (!r.ok) return void toast.error(r.message)
    setOpen(false)
    if (r.data.published.length) toast.success(`${r.data.published.length} ${r.data.published.length === 1 ? "item is" : "items are"} now live`)
    for (const s of r.data.skipped) toast.error(`${s.title}: ${s.reason}`, { duration: 10000 })
    notifyAdminChanged()
    router.refresh()
  }

  return (
    <>
      <Button size="sm" variant={items.length ? "default" : "outline"} disabled={items.length === 0} onClick={() => setOpen(true)}>
        <RocketIcon data-icon="inline-start" />{items.length ? `Publish (${items.length})` : "Everything is live"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>Publish changes</DialogTitle><DialogDescription>These changes will appear on your store right away.</DialogDescription></DialogHeader>
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {items.map((i) => (
              <li key={i.id} className="flex flex-col gap-1 p-3">
                <Link href={i.kind === "product" ? `/admin/products/${i.id}` : i.kind === "home" ? "/admin/homepage" : "/admin/categories"} onClick={() => setOpen(false)} className="font-medium hover:underline">{i.title}</Link>
                <span className="text-muted-foreground">{i.isNew ? "New, not yet on your store" : i.fields.length ? `Changed: ${i.fields.join(", ")}` : "Pending changes"}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={publish}>{busy && <Spinner data-icon="inline-start" />}Publish {items.length} {items.length === 1 ? "item" : "items"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
