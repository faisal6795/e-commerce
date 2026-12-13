"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState } from "react"
import { ImagePlusIcon, StarIcon, XIcon } from "lucide-react"
import { toast } from "sonner"
import { productDraftSchema, type AdminCategoryRow, type AdminProductDetail, type ProductDraft } from "@ecom/shared"
import { ProductImage } from "@/components/shop/product-image"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { paiseToRupees, rupeesToPaise, slugify } from "@/lib/money"
import { notifyAdminChanged } from "./publish-bar"
import { VariantsPanel } from "./variants-panel"
import { ProductStatusBadge } from "./status-badge"

type F = { title: string; slug: string; description: string; categoryId: string; price: string; compareAt: string; taxPct: string; sku: string; stock: string; isFeatured: boolean; imageKeys: string[] }
const fromDraft = (d: ProductDraft, stock = "0"): F => ({ title: d.title, slug: d.slug, description: d.description, categoryId: d.categoryId ?? "none", price: paiseToRupees(d.variant.pricePaise), compareAt: paiseToRupees(d.variant.compareAtPaise), taxPct: String(d.variant.taxBps / 100), sku: d.variant.sku, stock, isFeatured: d.isFeatured, imageKeys: d.imageKeys })
const BLANK = (taxBps: number): F => ({ title: "", slug: "", description: "", categoryId: "none", price: "", compareAt: "", taxPct: String(taxBps / 100), sku: "", stock: "0", isFeatured: false, imageKeys: [] })

const PATHS: Record<string, string> = { title: "title", slug: "slug", description: "description", "variant.sku": "sku", "variant.pricePaise": "price", "variant.compareAtPaise": "compareAt", "variant.taxBps": "taxPct", imageKeys: "images" }

export function ProductEditor({ product, categories, defaultTaxBps, variantsOn = false }: { product: AdminProductDetail | null; categories: AdminCategoryRow[]; defaultTaxBps: number; variantsOn?: boolean }) {
  const router = useRouter()
  const [f, setF] = useState<F>(product ? fromDraft(product.effective) : BLANK(defaultTaxBps))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<"" | "save" | "publish" | "upload">("")
  const [slugTouched, setSlugTouched] = useState(!!product)
  const [adjust, setAdjust] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))

  function toDraft(): ProductDraft | null {
    const price = rupeesToPaise(f.price)
    const compare = f.compareAt.trim() ? rupeesToPaise(f.compareAt) : null
    const tax = Number(f.taxPct)
    const next: Record<string, string> = {}
    if (price === null) next.price = "Enter a price like 499 or 499.50"
    if (f.compareAt.trim() && compare === null) next.compareAt = "Enter a price like 599"
    if (!Number.isFinite(tax) || tax < 0 || tax > 28) next.taxPct = "Enter a GST rate between 0 and 28"
    if (price === null || (f.compareAt.trim() && compare === null) || !Number.isFinite(tax)) { setErrors(next); return null }
    const r = productDraftSchema.safeParse({
      title: f.title, slug: f.slug, description: f.description, categoryId: f.categoryId === "none" ? null : f.categoryId, imageKeys: f.imageKeys, isFeatured: f.isFeatured,
      variant: { sku: f.sku, pricePaise: price, compareAtPaise: compare, taxBps: Math.round(tax * 100) },
    })
    if (!r.success) { for (const i of r.error.issues) next[PATHS[i.path.join(".")] ?? i.path.join(".")] ||= i.message; setErrors(next); return null }
    if (Object.keys(next).length) { setErrors(next); return null }
    setErrors({})
    return r.data
  }

  async function save(thenPublish: boolean) {
    const d = toDraft()
    if (!d) return void toast.error("Please fix the highlighted fields")
    setBusy(thenPublish ? "publish" : "save")
    const stock = Number.parseInt(f.stock || "0", 10)
    const r = product ? await api<{ product: AdminProductDetail }>(`/admin/products/${product.id}`, { method: "PUT", body: d }) : await api<{ product: AdminProductDetail }>("/admin/products", { body: { ...d, stock: Number.isFinite(stock) && stock >= 0 ? stock : 0 } })
    if (!r.ok) {
      setBusy("")
      setErrors({ ...(r.code === "slug_taken" ? { slug: r.message } : r.code === "sku_taken" ? { sku: r.message } : {}) })
      return void toast.error(r.message)
    }
    const id = r.data.product.id
    if (thenPublish) {
      const p = await api<{ published: string[]; skipped: { reason: string }[] }>(`/admin/products/${id}/publish`, { body: {} })
      setBusy("")
      if (!p.ok) return void toast.error(p.message)
      if (p.data.skipped.length) toast.error(p.data.skipped[0].reason, { duration: 10000 })
      else toast.success("Published. It's live on your store")
    } else { setBusy(""); toast.success(product?.status === "live" || product?.status === "changes" ? "Draft saved. Not live until you publish" : "Saved. Not on your store until you publish") }
    notifyAdminChanged()
    if (!product) router.push(`/admin/products/${id}`)
    else router.refresh()
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy("upload")
    const keys: string[] = []
    for (const file of Array.from(files).slice(0, 8 - f.imageKeys.length)) {
      const fd = new FormData(); fd.append("file", file)
      const res = await fetch("/api/admin/uploads", { method: "POST", body: fd })
      const json = await res.json().catch(() => ({}))
      if (res.ok) keys.push(json.key)
      else toast.error(`${file.name}: ${json?.error?.message ?? "upload failed"}`)
    }
    setBusy("")
    if (keys.length) set("imageKeys", [...f.imageKeys, ...keys])
    if (fileRef.current) fileRef.current.value = ""
  }

  async function act(path: string, ok: string, method = "POST") {
    const r = await api(path, { method, body: method === "DELETE" ? undefined : {} })
    if (!r.ok) return void toast.error(r.message)
    toast.success(ok); notifyAdminChanged()
    if (method === "DELETE") router.push("/admin/products"); else router.refresh()
  }

  async function applyStock() {
    const n = Number.parseInt(adjust, 10)
    if (!product || !Number.isInteger(n) || n === 0) return void toast.error("Enter a number like 10 or -3")
    const r = await api(`/admin/products/${product.id}/stock`, { body: { delta: n } })
    if (!r.ok) return void toast.error(r.message)
    toast.success("Stock updated"); setAdjust(""); router.refresh()
  }

  const err = (k: string) => errors[k] && <FieldError>{errors[k]}</FieldError>
  const text = (k: keyof F, label: string, extra: { type?: string; hint?: string; inputMode?: "decimal" | "numeric" } = {}) => (
    <Field data-invalid={!!errors[k]}>
      <FieldLabel htmlFor={k}>{label}</FieldLabel>
      <Input id={k} type={extra.type} inputMode={extra.inputMode} aria-invalid={!!errors[k]} value={String(f[k])} onChange={(e) => set(k, e.target.value as never)} />
      {extra.hint && <FieldDescription>{extra.hint}</FieldDescription>}
      {err(k)}
    </Field>
  )
  const catLabel = f.categoryId === "none" ? "No category" : (categories.find((c) => c.id === f.categoryId)?.name ?? "No category")

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><Link href="/admin/products" className="text-sm text-muted-foreground underline underline-offset-4">All products</Link><h1 className="text-xl font-semibold">{product ? "Edit product" : "New product"}</h1></div>
        {product && <ProductStatusBadge status={product.status} />}
      </div>
      {product?.draft && <Alert><AlertDescription>You&apos;re looking at <strong>unpublished changes</strong>. Your store still shows the live version until you publish.</AlertDescription></Alert>}

      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={!!errors.title}>
              <FieldLabel htmlFor="title">Name</FieldLabel>
              <Input id="title" aria-invalid={!!errors.title} value={f.title} onChange={(e) => { set("title", e.target.value); if (!slugTouched) set("slug", slugify(e.target.value)) }} />
              {err("title")}
            </Field>
            <Field data-invalid={!!errors.slug}>
              <FieldLabel htmlFor="slug">Web address</FieldLabel>
              <Input id="slug" aria-invalid={!!errors.slug} value={f.slug} onChange={(e) => { setSlugTouched(true); set("slug", slugify(e.target.value)) }} />
              <FieldDescription>Appears in the link: /products/{f.slug || "…"}</FieldDescription>
              {err("slug")}
            </Field>
            <Field>
              <FieldLabel htmlFor="description">Description</FieldLabel>
              <Textarea id="description" rows={5} value={f.description} onChange={(e) => set("description", e.target.value)} />
              {err("description")}
            </Field>
            <Field>
              <FieldLabel htmlFor="category">Category</FieldLabel>
              <Select value={f.categoryId} onValueChange={(v) => v && set("categoryId", v)}>
                <SelectTrigger id="category" className="w-full sm:w-72"><SelectValue>{catLabel}</SelectValue></SelectTrigger>
                <SelectContent><SelectGroup><SelectItem value="none">No category</SelectItem>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
            </Field>
            <Field orientation="horizontal"><Switch id="featured" checked={f.isFeatured} onCheckedChange={(v: boolean) => set("isFeatured", v)} /><FieldLabel htmlFor="featured" className="font-normal">Show in &ldquo;Featured&rdquo; on the home page</FieldLabel></Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Photos</CardTitle><CardDescription>The first photo is the cover. JPEG, PNG, WebP or AVIF, up to 5 MB each.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {err("images")}
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {f.imageKeys.map((k, i) => (
              <li key={k} className="group relative overflow-hidden rounded-lg border">
                <ProductImage imageKey={k} alt={`Photo ${i + 1}`} />
                <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-background/90 p-1">
                  {i === 0 ? <span className="px-1 text-xs font-medium">Cover</span> : <Button size="icon-sm" variant="ghost" aria-label="Make cover photo" onClick={() => set("imageKeys", [k, ...f.imageKeys.filter((x) => x !== k)])}><StarIcon /></Button>}
                  <Button size="icon-sm" variant="ghost" aria-label="Remove photo" onClick={() => set("imageKeys", f.imageKeys.filter((x) => x !== k))}><XIcon /></Button>
                </div>
              </li>
            ))}
          </ul>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => upload(e.target.files)} />
          <div><Button variant="outline" disabled={busy === "upload" || f.imageKeys.length >= 8} onClick={() => fileRef.current?.click()}>{busy === "upload" ? <Spinner data-icon="inline-start" /> : <ImagePlusIcon data-icon="inline-start" />}Add photos</Button></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Pricing</CardTitle><CardDescription>Prices include GST. The tax rate is what&apos;s contained in the price.</CardDescription></CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-3">
              {text("price", "Price (₹)", { inputMode: "decimal" })}
              {text("compareAt", "Compare-at price (₹)", { inputMode: "decimal", hint: "Optional. Shows as the crossed-out price." })}
              {text("taxPct", "GST rate (%)", { inputMode: "decimal" })}
            </div>
            {text("sku", "SKU")}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Inventory</CardTitle><CardDescription>Stock changes straight away. It isn&apos;t part of Publish, so it always matches real orders.</CardDescription></CardHeader>
        <CardContent>
          {product ? (
            <FieldGroup>
              <p className="text-sm">Available: <strong className="tabular-nums">{product.stock}</strong>{product.reserved > 0 && <span className="text-muted-foreground"> · {product.reserved} held by checkouts in progress</span>}</p>
              <Field>
                <FieldLabel htmlFor="adjust">Add or remove stock</FieldLabel>
                <div className="flex gap-2"><Input id="adjust" className="max-w-40" inputMode="numeric" placeholder="+10 or -3" value={adjust} onChange={(e) => setAdjust(e.target.value)} /><Button variant="outline" onClick={applyStock}>Apply</Button></div>
              </Field>
            </FieldGroup>
          ) : text("stock", "Starting stock", { inputMode: "numeric" })}
        </CardContent>
      </Card>

      {product && variantsOn && <VariantsPanel productId={product.id} defaultTaxBps={defaultTaxBps} />}

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <Button disabled={!!busy} onClick={() => save(false)}>{busy === "save" && <Spinner data-icon="inline-start" />}Save draft</Button>
        <Button variant="secondary" disabled={!!busy} onClick={() => save(true)}>{busy === "publish" && <Spinner data-icon="inline-start" />}Save &amp; publish</Button>
        {product && (
          <div className="ml-auto flex flex-wrap gap-2">
            {product.draft && <Button variant="outline" onClick={() => act(`/admin/products/${product.id}/discard`, "Changes discarded")}>Discard changes</Button>}
            {(product.status === "live" || product.status === "changes") && <Button variant="outline" onClick={() => act(`/admin/products/${product.id}/unpublish`, "Taken off your store")}>Take offline</Button>}
            <Button variant="ghost" onClick={() => confirm("Delete this product? This can't be undone.") && act(`/admin/products/${product.id}`, "Product deleted", "DELETE")}>Delete</Button>
          </div>
        )}
      </div>
    </div>
  )
}
