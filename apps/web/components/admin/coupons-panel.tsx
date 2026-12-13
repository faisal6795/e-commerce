"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { couponSchema, formatINR, type CouponDto } from "@ecom/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { paiseToRupees, rupeesToPaise } from "@/lib/money"

const day = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 10) : "")
const parseDay = (s: string, end: boolean) => (s ? new Date(`${s}T${end ? "23:59:59" : "00:00:00"}`).getTime() : null)
const label = (c: CouponDto) => (c.type === "percent" ? `${c.value}% off` : `${formatINR(c.value)} off`)

export function CouponsPanel({ coupons }: { coupons: CouponDto[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<CouponDto | "new" | null>(null)
  const done = (m: string) => { toast.success(m); setEditing(null); router.refresh() }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Coupons</h1><Button onClick={() => setEditing("new")}><PlusIcon data-icon="inline-start" />New coupon</Button></div>
      {coupons.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No coupons yet</EmptyTitle><EmptyDescription>Create a code customers can enter at checkout.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Discount</TableHead><TableHead>Used</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>{coupons.map((c) => {
            const expired = c.expiresAt !== null && c.expiresAt < Date.now()
            return (
              <TableRow key={c.id}>
                <TableCell className="font-mono font-medium">{c.code}</TableCell>
                <TableCell>{label(c)}{c.minSubtotalPaise > 0 && <div className="text-xs text-muted-foreground">min {formatINR(c.minSubtotalPaise)}</div>}</TableCell>
                <TableCell className="tabular-nums">{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ""}</TableCell>
                <TableCell><Badge variant={c.isActive && !expired ? "default" : "outline"}>{!c.isActive ? "Off" : expired ? "Expired" : "Active"}</Badge></TableCell>
                <TableCell className="text-right"><div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setEditing(c)}>Edit</Button>
                  <Button variant="ghost" size="sm" onClick={async () => { if (!confirm(`Delete ${c.code}?`)) return; const r = await api(`/admin/coupons/${c.id}`, { method: "DELETE" }); r.ok ? done("Coupon deleted") : toast.error(r.message) }}>Delete</Button>
                </div></TableCell>
              </TableRow>
            )
          })}</TableBody>
        </Table></div>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto"><DialogHeader><DialogTitle>{editing === "new" ? "New coupon" : "Edit coupon"}</DialogTitle><DialogDescription>Coupons apply to new carts straight away.</DialogDescription></DialogHeader>
          {editing && <CouponForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? null : editing} onSaved={done} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CouponForm({ initial, onSaved }: { initial: CouponDto | null; onSaved: (m: string) => void }) {
  const [v, setV] = useState({
    code: initial?.code ?? "", type: initial?.type ?? "percent", value: initial ? (initial.type === "fixed" ? paiseToRupees(initial.value) : String(initial.value)) : "",
    min: paiseToRupees(initial?.minSubtotalPaise || null), max: initial?.maxUses ? String(initial.maxUses) : "", from: day(initial?.startsAt ?? null), to: day(initial?.expiresAt ?? null), active: initial?.isActive ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: keyof typeof v, x: string | boolean) => setV((s) => ({ ...s, [k]: x }))
  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = v.type === "fixed" ? rupeesToPaise(v.value) : Number.parseInt(v.value, 10)
    const min = v.min.trim() ? rupeesToPaise(v.min) : 0
    const n: Record<string, string> = {}
    if (value === null || !Number.isFinite(value)) n.value = v.type === "fixed" ? "Enter an amount like 100" : "Enter a whole percent like 10"
    if (min === null) n.min = "Enter an amount like 499"
    if (Object.keys(n).length) return setErrors(n)
    const r = couponSchema.safeParse({ code: v.code, type: v.type, value, minSubtotalPaise: min, maxUses: v.max ? Number.parseInt(v.max, 10) : null, startsAt: parseDay(v.from, false), expiresAt: parseDay(v.to, true), isActive: v.active })
    if (!r.success) { const m: Record<string, string> = {}; for (const i of r.error.issues) m[String(i.path[0])] ||= i.message; return setErrors(m) }
    const res = await api(initial ? `/admin/coupons/${initial.id}` : "/admin/coupons", { method: initial ? "PUT" : "POST", body: r.data })
    if (res.ok) return onSaved("Coupon saved")
    setErrors({ [res.code === "code_taken" ? "code" : "maxUses"]: res.message })
  }
  const err = (k: string) => errors[k] && <FieldError>{errors[k]}</FieldError>
  return (
    <form onSubmit={submit} noValidate><FieldGroup>
      <Field data-invalid={!!errors.code}><FieldLabel htmlFor="ccode">Code</FieldLabel><Input id="ccode" className="font-mono uppercase" aria-invalid={!!errors.code} value={v.code} onChange={(e) => set("code", e.target.value.toUpperCase())} />{err("code")}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field><FieldLabel htmlFor="ctype">Type</FieldLabel>
          <Select value={v.type} onValueChange={(x) => x && set("type", x)}><SelectTrigger id="ctype" className="w-full"><SelectValue>{v.type === "percent" ? "Percent off" : "Fixed amount off"}</SelectValue></SelectTrigger><SelectContent><SelectGroup><SelectItem value="percent">Percent off</SelectItem><SelectItem value="fixed">Fixed amount off</SelectItem></SelectGroup></SelectContent></Select></Field>
        <Field data-invalid={!!errors.value}><FieldLabel htmlFor="cvalue">{v.type === "percent" ? "Percent (max 90)" : "Amount (₹)"}</FieldLabel><Input id="cvalue" inputMode="decimal" aria-invalid={!!errors.value} value={v.value} onChange={(e) => set("value", e.target.value)} />{err("value")}</Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={!!errors.minSubtotalPaise || !!errors.min}><FieldLabel htmlFor="cmin">Minimum spend (₹)</FieldLabel><Input id="cmin" inputMode="decimal" value={v.min} onChange={(e) => set("min", e.target.value)} />{err("min")}</Field>
        <Field data-invalid={!!errors.maxUses}><FieldLabel htmlFor="cmax">Total uses</FieldLabel><Input id="cmax" inputMode="numeric" value={v.max} onChange={(e) => set("max", e.target.value)} /><FieldDescription>Leave empty for unlimited.</FieldDescription>{err("maxUses")}</Field>
        <Field><FieldLabel htmlFor="cfrom">Starts</FieldLabel><Input id="cfrom" type="date" value={v.from} onChange={(e) => set("from", e.target.value)} /></Field>
        <Field data-invalid={!!errors.expiresAt}><FieldLabel htmlFor="cto">Ends</FieldLabel><Input id="cto" type="date" value={v.to} onChange={(e) => set("to", e.target.value)} />{err("expiresAt")}</Field>
      </div>
      <Field orientation="horizontal"><Switch id="cactive" checked={v.active} onCheckedChange={(x: boolean) => set("active", x)} /><FieldLabel htmlFor="cactive" className="font-normal">Active</FieldLabel></Field>
      <Button type="submit">Save coupon</Button>
    </FieldGroup></form>
  )
}
