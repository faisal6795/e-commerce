"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"
import { categoryDraftSchema, type AdminCategoryRow } from "@ecom/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api } from "@/lib/api"
import { slugify } from "@/lib/money"
import { notifyAdminChanged } from "./publish-bar"

export function CategoriesPanel({ rows }: { rows: AdminCategoryRow[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<AdminCategoryRow | "new" | null>(null)
  const done = (msg: string) => { toast.success(msg); setEditing(null); notifyAdminChanged(); router.refresh() }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Categories</h1><Button onClick={() => setEditing("new")}><PlusIcon data-icon="inline-start" />Add category</Button></div>
      {rows.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No categories yet</EmptyTitle><EmptyDescription>Categories help shoppers browse your products.</EmptyDescription></EmptyHeader></Empty> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Products</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">/{c.slug}</div></TableCell>
                  <TableCell><Badge variant={c.status === "live" ? "default" : c.status === "changes" ? "secondary" : "outline"}>{c.status === "live" ? "Live" : c.status === "changes" ? "Unpublished changes" : "Not published"}</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">{c.productCount}</TableCell>
                  <TableCell className="text-right"><div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditing(c)}>Edit</Button>
                    <Button variant="ghost" size="sm" onClick={async () => { if (!confirm(`Delete "${c.name}"? Its products stay but lose this category.`)) return; const r = await api(`/admin/categories/${c.id}`, { method: "DELETE" }); r.ok ? done("Category deleted") : toast.error(r.message) }}>Delete</Button>
                  </div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing === "new" ? "Add category" : "Edit category"}</DialogTitle><DialogDescription>Changes go live when you publish.</DialogDescription></DialogHeader>
          {editing && <CategoryForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? null : editing} onSaved={done} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CategoryForm({ initial, onSaved }: { initial: AdminCategoryRow | null; onSaved: (m: string) => void }) {
  const [name, setName] = useState(initial?.name ?? "")
  const [slug, setSlug] = useState(initial?.slug ?? "")
  const [pos, setPos] = useState(String(initial?.position ?? 0))
  const [touched, setTouched] = useState(!!initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  async function submit(e: FormEvent) {
    e.preventDefault()
    const r = categoryDraftSchema.safeParse({ name, slug, position: Number.parseInt(pos || "0", 10) })
    if (!r.success) { const n: Record<string, string> = {}; for (const i of r.error.issues) n[String(i.path[0])] ||= i.message; return setErrors(n) }
    const res = await api(initial ? `/admin/categories/${initial.id}` : "/admin/categories", { method: initial ? "PUT" : "POST", body: r.data })
    if (res.ok) return onSaved(initial ? "Category saved as a draft" : "Category added. Publish it to show it")
    setErrors({ [res.code === "slug_taken" ? "slug" : "name"]: res.message })
  }
  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        <Field data-invalid={!!errors.name}><FieldLabel htmlFor="cname">Name</FieldLabel><Input id="cname" aria-invalid={!!errors.name} value={name} onChange={(e) => { setName(e.target.value); if (!touched) setSlug(slugify(e.target.value)) }} />{errors.name && <FieldError>{errors.name}</FieldError>}</Field>
        <Field data-invalid={!!errors.slug}><FieldLabel htmlFor="cslug">Web address</FieldLabel><Input id="cslug" aria-invalid={!!errors.slug} value={slug} onChange={(e) => { setTouched(true); setSlug(slugify(e.target.value)) }} />{errors.slug && <FieldError>{errors.slug}</FieldError>}</Field>
        <Field><FieldLabel htmlFor="cpos">Order</FieldLabel><Input id="cpos" className="max-w-24" inputMode="numeric" value={pos} onChange={(e) => setPos(e.target.value)} /></Field>
        <Button type="submit">Save</Button>
      </FieldGroup>
    </form>
  )
}
