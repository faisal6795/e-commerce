"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { paiseToRupees, rupeesToPaise } from "@/lib/money"

type S = { name: string; supportEmail: string; gstin: string; flatShippingPaise: number; freeShippingOverPaise: number | null; defaultTaxBps: number }

export function SettingsForm({ settings, canEditFreeShipping }: { settings: S; canEditFreeShipping: boolean }) {
  const router = useRouter()
  const [v, setV] = useState({ name: settings.name, supportEmail: settings.supportEmail, gstin: settings.gstin, flat: paiseToRupees(settings.flatShippingPaise), free: paiseToRupees(settings.freeShippingOverPaise), tax: String(settings.defaultTaxBps / 100) })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof v, x: string) => setV((s) => ({ ...s, [k]: x }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const flat = rupeesToPaise(v.flat || "0"), free = v.free.trim() ? rupeesToPaise(v.free) : null, tax = Number(v.tax)
    const n: Record<string, string> = {}
    if (flat === null) n.flat = "Enter an amount like 49"
    if (v.free.trim() && free === null) n.free = "Enter an amount like 999"
    if (!Number.isFinite(tax) || tax < 0 || tax > 28) n.tax = "Enter a rate between 0 and 28"
    if (Object.keys(n).length) return setErrors(n)
    setBusy(true)
    const r = await api("/admin/settings", { method: "PUT", body: { name: v.name, supportEmail: v.supportEmail, gstin: v.gstin, flatShippingPaise: flat, freeShippingOverPaise: free, defaultTaxBps: Math.round(tax * 100) } })
    setBusy(false)
    if (r.ok) { setErrors({}); toast.success("Settings saved"); router.refresh() } else { setErrors({ name: r.fields.name ?? "", gstin: r.fields.gstin ?? "", supportEmail: r.fields.supportEmail ?? "" }); toast.error(r.message) }
  }
  const field = (k: keyof typeof v, label: string, hint?: string, mode?: "decimal") => (
    <Field data-invalid={!!errors[k]}><FieldLabel htmlFor={k}>{label}</FieldLabel><Input id={k} inputMode={mode} aria-invalid={!!errors[k]} value={v[k]} onChange={(e) => set(k, e.target.value)} />{hint && <FieldDescription>{hint}</FieldDescription>}{errors[k] && <FieldError>{errors[k]}</FieldError>}</Field>
  )
  return (
    <form onSubmit={submit} noValidate className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-xl font-semibold">Settings</h1>
      <Card><CardHeader><CardTitle>Store</CardTitle></CardHeader><CardContent><FieldGroup>{field("name", "Store name")}{field("supportEmail", "Support email", "Shown to customers in emails.")}{field("gstin", "GSTIN", "Optional. 15 characters.")}</FieldGroup></CardContent></Card>
      <Card>
        <CardHeader><CardTitle>Shipping and tax</CardTitle><CardDescription>Applied to new orders straight away. Prices include GST.</CardDescription></CardHeader>
        <CardContent><FieldGroup>
          {field("flat", "Flat shipping per order (₹)", "Use 0 for free shipping.", "decimal")}
          {canEditFreeShipping ? field("free", "Free shipping over (₹)", "Orders at or above this amount ship free. Leave empty for none.", "decimal") : <p className="text-sm text-muted-foreground">A free-shipping threshold is available with the Advanced shipping &amp; tax feature. Ask your platform administrator to enable it.</p>}
          {field("tax", "Default GST rate for new products (%)", undefined, "decimal")}
        </FieldGroup></CardContent>
      </Card>
      <div><Button type="submit" disabled={busy}>Save settings</Button></div>
    </form>
  )
}
