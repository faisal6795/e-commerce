"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { PlusIcon } from "lucide-react"
import { createStoreSchema, inviteAdminSchema } from "@ecom/shared"
import { AuthForm } from "@/components/auth/auth-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"

export type StoreRow = { id: string; slug: string; name: string; status: "active" | "suspended"; createdAt: number; admins: number; customers: number }
type AdminRow = { id: string; email: string; name: string; status: "active" | "suspended"; pending: boolean | number }

export function StoresPanel({ stores }: { stores: StoreRow[] }) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState<StoreRow | null>(null)
  const [featuring, setFeaturing] = useState<StoreRow | null>(null)

  async function manage(s: StoreRow) {
    const res = await api("/superadmin/view-store", { body: { storeId: s.id } })
    if (res.ok) router.push("/admin")
    else toast.error(res.message)
  }

  async function setStatus(s: StoreRow) {
    const status = s.status === "active" ? "suspended" : "active"
    const res = await api(`/superadmin/stores/${s.id}/status`, { method: "PATCH", body: { status } })
    if (res.ok) { toast.success(`${s.name} ${status === "active" ? "reactivated" : "suspended"}`); router.refresh() }
    else toast.error(res.message)
  }

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Stores</h2>
          <p className="text-sm text-muted-foreground">Each store has its own admins, customers, catalog and feature flags.</p>
        </div>
        <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" />New store</Button>
      </div>

      {stores.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>No stores yet</EmptyTitle><EmptyDescription>Create the first store and invite its admin.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Store</TableHead><TableHead>Status</TableHead>
                <TableHead className="text-right">Admins</TableHead><TableHead className="text-right">Customers</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.map((s) => (
                <TableRow key={s.id}>
                  <TableCell><div className="font-medium">{s.name}</div><div className="text-xs text-muted-foreground">{s.slug}</div></TableCell>
                  <TableCell><Badge variant={s.status === "active" ? "secondary" : "destructive"}>{s.status}</Badge></TableCell>
                  <TableCell className="text-right">{s.admins}</TableCell>
                  <TableCell className="text-right">{s.customers}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => manage(s)}>Manage</Button>
                      <Button variant="outline" size="sm" onClick={() => setFeaturing(s)}>Features</Button>
                      <Button variant="outline" size="sm" onClick={() => setManaging(s)}>Admins</Button>
                      <Button variant="outline" size="sm" onClick={() => setStatus(s)}>{s.status === "active" ? "Suspend" : "Reactivate"}</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New store</DialogTitle>
            <DialogDescription>Creates the store and emails its first admin an invite.</DialogDescription>
          </DialogHeader>
          <AuthForm
            endpoint="/superadmin/stores" schema={createStoreSchema} submitLabel="Create store"
            fields={[
              { name: "name", label: "Store name" },
              { name: "slug", label: "Store address (slug)", placeholder: "my-store" },
              { name: "adminName", label: "Admin name" },
              { name: "adminEmail", label: "Admin email", type: "email" },
            ]}
            onSuccess={() => { setCreating(false); toast.success("Store created, invite sent"); router.refresh() }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={!!featuring} onOpenChange={(o) => !o && setFeaturing(null)}>
        <DialogContent>{featuring && <FeaturesDialog store={featuring} />}</DialogContent>
      </Dialog>

      <Dialog open={!!managing} onOpenChange={(o) => !o && setManaging(null)}>
        <DialogContent>{managing && <AdminsDialog store={managing} onChanged={() => router.refresh()} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function AdminsDialog({ store, onChanged }: { store: StoreRow; onChanged: () => void }) {
  const [admins, setAdmins] = useState<AdminRow[] | null>(null)
  const load = useCallback(async () => {
    const res = await api<{ admins: AdminRow[] }>(`/superadmin/stores/${store.id}/admins`)
    if (res.ok) setAdmins(res.data.admins)
    else toast.error(res.message)
  }, [store.id])
  useEffect(() => { void load() }, [load])

  async function toggle(a: AdminRow) {
    const res = await api(`/superadmin/admins/${a.id}/status`, { method: "PATCH", body: { status: a.status === "active" ? "suspended" : "active" } })
    if (res.ok) void load()
    else toast.error(res.message)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{store.name} admins</DialogTitle>
        <DialogDescription>Admins can manage this store only.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col divide-y rounded-lg border">
        {admins === null && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
        {admins?.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{a.name}</div>
              <div className="truncate text-xs text-muted-foreground">{a.email}{a.pending ? " · invite pending" : ""}</div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={a.status === "active" ? "secondary" : "destructive"}>{a.status}</Badge>
              <Button variant="ghost" size="sm" onClick={async () => { const r = await api(`/superadmin/admins/${a.id}/reset-password`, { body: {} }); r.ok ? toast.success("Reset link sent") : toast.error(r.message) }}>Send reset link</Button>
              <Button variant="outline" size="sm" onClick={() => toggle(a)}>{a.status === "active" ? "Suspend" : "Reactivate"}</Button>
            </div>
          </div>
        ))}
      </div>
      <h3 className="text-sm font-medium">Invite another admin</h3>
      <AuthForm
        endpoint={`/superadmin/stores/${store.id}/admins`} schema={inviteAdminSchema} submitLabel="Send invite"
        fields={[{ name: "name", label: "Name" }, { name: "email", label: "Email", type: "email" }]}
        onSuccess={() => { toast.success("Invite sent"); void load(); onChanged() }}
      />
    </>
  )
}

type FlagRow = { key: string; label: string; default: boolean; enabled: boolean }

/** Per-store feature switches. Only the superadmin sees this; the API enforces the same rule. */
function FeaturesDialog({ store }: { store: StoreRow }) {
  const [flags, setFlags] = useState<FlagRow[] | null>(null)
  useEffect(() => {
    api<{ flags: FlagRow[] }>(`/superadmin/stores/${store.id}/flags`).then((r) => (r.ok ? setFlags(r.data.flags) : toast.error(r.message)))
  }, [store.id])

  async function toggle(f: FlagRow, enabled: boolean) {
    setFlags((cur) => cur && cur.map((x) => (x.key === f.key ? { ...x, enabled } : x)))
    const res = await api(`/superadmin/stores/${store.id}/flags/${f.key}`, { method: "PUT", body: { enabled } })
    if (!res.ok) {
      toast.error(res.message)
      setFlags((cur) => cur && cur.map((x) => (x.key === f.key ? { ...x, enabled: !enabled } : x)))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{store.name} features</DialogTitle>
        <DialogDescription>Core shopping, checkout and payments are always on. Switch optional features per store.</DialogDescription>
      </DialogHeader>
      <div className="flex max-h-96 flex-col divide-y overflow-y-auto rounded-lg border">
        {flags === null && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
        {flags?.map((f) => (
          <label key={f.key} className="flex cursor-pointer items-center justify-between gap-3 p-3 text-sm">
            <span>{f.label}</span>
            <Switch checked={f.enabled} onCheckedChange={(v: boolean) => toggle(f, v)} aria-label={f.label} />
          </label>
        ))}
      </div>
    </>
  )
}
