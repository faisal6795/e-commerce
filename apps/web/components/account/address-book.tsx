"use client"

import { useState } from "react"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { MAX_SAVED_ADDRESSES, type SavedAddressDto } from "@ecom/shared"
import { AddressForm } from "@/components/checkout/address-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { api } from "@/lib/api"

export function AddressBook({ initial }: { initial: SavedAddressDto[] }) {
  const [list, setList] = useState(initial)
  const [editing, setEditing] = useState<SavedAddressDto | "new" | null>(null)

  async function run(p: ReturnType<typeof api<{ addresses: SavedAddressDto[] }>>, ok?: string) {
    const r = await p
    if (!r.ok) return void toast.error(r.message)
    setList(r.data.addresses)
    if (ok) toast.success(ok)
    return true
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{list.length} of {MAX_SAVED_ADDRESSES} saved</p>
        <Button disabled={list.length >= MAX_SAVED_ADDRESSES} onClick={() => setEditing("new")}><PlusIcon data-icon="inline-start" />Add address</Button>
      </div>
      {list.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>No saved addresses</EmptyTitle><EmptyDescription>Save one to check out faster next time.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{a.fullName}</span>{a.isDefault && <Badge variant="secondary">Default</Badge>}</div>
              <p className="text-muted-foreground">{a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />{a.city}, {a.state} {a.postalCode}<br />{a.phone}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(a)}>Edit</Button>
                {!a.isDefault && <Button variant="outline" size="sm" onClick={() => run(api(`/account/addresses/${a.id}/default`, { method: "POST", body: {} }), "Default address updated")}>Make default</Button>}
                <Button variant="ghost" size="sm" onClick={() => run(api(`/account/addresses/${a.id}`, { method: "DELETE" }), "Address removed")}>Delete</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{editing === "new" ? "Add address" : "Edit address"}</DialogTitle><DialogDescription>Deliveries within India.</DialogDescription></DialogHeader>
          {editing && (
            <AddressForm
              initial={editing === "new" ? {} : { ...editing, line2: editing.line2 ?? undefined }}
              saveLabel="Make this my default address" initialSave={editing !== "new" && editing.isDefault}
              submitLabel="Save address"
              onSubmit={async (addr, isDefault) => {
                const body = { ...addr, isDefault }
                const ok = await run(editing === "new" ? api("/account/addresses", { body }) : api(`/account/addresses/${editing.id}`, { method: "PUT", body }), "Address saved")
                if (ok) setEditing(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
