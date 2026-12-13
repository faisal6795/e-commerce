"use client"

import { useEffect, useState } from "react"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { formatINR, variantSchema, type AdminVariantDto } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { paiseToRupees, rupeesToPaise } from "@/lib/money"

const BLANK = { title: "", option: "", sku: "", price: "", compareAt: "", stock: "0", low: "5" }

/** Extra variants (size, colour...). They go live immediately, so new ones start at 0 stock. */
export function VariantsPanel({ productId, defaultTaxBps }: { productId: string; defaultTaxBps: number }) {
  const [list, setList] = useState<AdminVariantDto[] | null>(null)
  const [f, setF] = useState(BLANK)
  const [adding, setAdding] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [adjust, setAdjust] = useState<Record<string, string>>({})
  useEffect(() => { api<{ variants: AdminVariantDto[] }>(`/admin/products/${productId}/variants`).then((r) => r.ok && setList(r.data.variants)) }, [productId])
  if (!list) return null

  async function add() {
    const price = rupeesToPaise(f.price), compare = f.compareAt.trim() ? rupeesToPaise(f.compareAt) : null
    const n: Record<string, string> = {}
    if (price === null) n.price = "Enter a price like 499"
    if (f.compareAt.trim() && compare === null) n.compareAt = "Enter a price like 599"
    const options = f.option.trim() ? { Option: f.option.trim() } : {}
    const parsed = variantSchema.safeParse({ title: f.title, options, sku: f.sku, pricePaise: price ?? 0, compareAtPaise: compare, taxBps: defaultTaxBps, lowStockThreshold: Number.parseInt(f.low || "5", 10) })
    if (!parsed.success) for (const i of parsed.error.issues) n[i.path[0] === "title" ? "title" : i.path[0] === "sku" ? "sku" : String(i.path[0])] ||= i.message
    if (Object.keys(n).length) return setErrors(n)
    const r = await api<{ variants: AdminVariantDto[] }>(`/admin/products/${productId}/variants`, { body: { ...parsed.data!, stock: Number.parseInt(f.stock || "0", 10) || 0 } })
    if (!r.ok) return void (r.code === "sku_taken" ? setErrors({ sku: r.message }) : toast.error(r.message))
    setList(r.data.variants); setF(BLANK); setErrors({}); setAdding(false); toast.success("Variant added. It's live right away")
  }
  const run = async (p: ReturnType<typeof api<{ variants: AdminVariantDto[] }>>, ok?: string) => { const r = await p; if (!r.ok) return void toast.error(r.message); setList(r.data.variants); if (ok) toast.success(ok) }
  const field = (k: keyof typeof BLANK, label: string, mode?: "decimal" | "numeric") => (
    <Field data-invalid={!!errors[k]}><FieldLabel htmlFor={`v-${k}`}>{label}</FieldLabel><Input id={`v-${k}`} inputMode={mode} aria-invalid={!!errors[k]} value={f[k]} onChange={(e) => setF((s) => ({ ...s, [k]: e.target.value }))} />{errors[k] && <FieldError>{errors[k]}</FieldError>}</Field>
  )

  return (
    <Card>
      <CardHeader><CardTitle>Variants</CardTitle><CardDescription>Sizes, colours and other choices. Variants are live as soon as you add them and don&apos;t use Publish. The main variant is edited above.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {list.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0"><p className="font-medium">{v.title}{v.isDefault && <span className="ml-2 text-xs text-muted-foreground">Main</span>}</p><p className="text-xs text-muted-foreground">{v.sku} · {formatINR(v.pricePaise)}{v.stock <= v.lowStockThreshold && " · low stock"}</p></div>
              <div className="flex flex-wrap items-center gap-2"><span className="tabular-nums">{v.stock} in stock</span>
                <Input aria-label={`Adjust stock for ${v.title}`} className="h-8 w-20" placeholder="+/-" inputMode="numeric" value={adjust[v.id] ?? ""} onChange={(e) => setAdjust((s) => ({ ...s, [v.id]: e.target.value }))} />
                <Button size="sm" variant="outline" onClick={async () => { const d = Number.parseInt(adjust[v.id] ?? "", 10); if (!Number.isInteger(d) || d === 0) return void toast.error("Enter a number like 10 or -3"); await run(api(`/admin/variants/${v.id}/stock`, { body: { delta: d } }), "Stock updated"); setAdjust((s) => ({ ...s, [v.id]: "" })) }}>Apply</Button>
                {!v.isDefault && <Button size="sm" variant="ghost" onClick={() => confirm(`Remove ${v.title}?`) && run(api(`/admin/variants/${v.id}`, { method: "DELETE" }), "Variant removed")}>Remove</Button>}
              </div>
            </li>
          ))}
        </ul>
        {adding ? (
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">{field("title", "Name (e.g. Large)")}{field("option", "Option value (optional)")}{field("sku", "SKU")}{field("price", "Price (₹)", "decimal")}{field("compareAt", "Compare-at price (₹)", "decimal")}{field("low", "Low-stock level", "numeric")}</div>
            <div className="flex gap-2"><Button onClick={add}>Add variant</Button><Button variant="ghost" onClick={() => { setAdding(false); setErrors({}) }}>Cancel</Button></div>
          </FieldGroup>
        ) : <div><Button variant="outline" onClick={() => { setF({ ...BLANK, price: paiseToRupees(list[0]?.pricePaise) }); setAdding(true) }}><PlusIcon data-icon="inline-start" />Add variant</Button></div>}
      </CardContent>
    </Card>
  )
}
