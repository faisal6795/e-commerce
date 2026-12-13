"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import { toast } from "sonner"
import { homeConfigSchema, type HomeConfig } from "@ecom/shared"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { api } from "@/lib/api"
import { notifyAdminChanged } from "./publish-bar"

const NAME = { categories: "Shop by category", featured: "Featured products", new: "New arrivals" }

export function HomepageEditor({ initial, hasChanges }: { initial: HomeConfig; hasChanges: boolean }) {
  const router = useRouter()
  const [c, setC] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const move = (i: number, d: -1 | 1) => setC((s) => { const a = [...s.sections]; [a[i], a[i + d]] = [a[i + d], a[i]]; return { ...s, sections: a } })
  async function save(publish: boolean) {
    const p = homeConfigSchema.safeParse(c)
    if (!p.success) { const n: Record<string, string> = {}; for (const i of p.error.issues) n[i.path.join(".")] ||= i.message; setErrors(n); return void toast.error("Please fix the highlighted fields") }
    setErrors({})
    const r = await api("/admin/home", { method: "PUT", body: p.data })
    if (!r.ok) return void toast.error(r.message)
    if (publish) { const q = await api("/admin/home/publish", { body: {} }); if (!q.ok) return void toast.error(q.message); toast.success("Homepage published") } else toast.success("Draft saved. Not live until you publish")
    notifyAdminChanged(); router.refresh()
  }
  const text = (path: string, label: string, get: string, set: (v: string) => void, hint?: string) => (
    <Field data-invalid={!!errors[path]}><FieldLabel htmlFor={path}>{label}</FieldLabel><Input id={path} aria-invalid={!!errors[path]} value={get} onChange={(e) => set(e.target.value)} />{hint && <FieldDescription>{hint}</FieldDescription>}{errors[path] && <FieldError>{errors[path]}</FieldError>}</Field>
  )
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-xl font-semibold">Homepage</h1>
      {hasChanges && <Alert><AlertDescription>You have <strong>unpublished homepage changes</strong>. Visitors still see the live version.</AlertDescription></Alert>}
      <Card><CardHeader><CardTitle>Announcement bar</CardTitle><CardDescription>A short message shown above every page. Leave empty to hide it.</CardDescription></CardHeader><CardContent>{text("announcement", "Message", c.announcement, (v) => setC({ ...c, announcement: v }))}</CardContent></Card>
      <Card><CardHeader><CardTitle>Hero banner</CardTitle></CardHeader><CardContent><FieldGroup>
        {text("hero.title", "Headline", c.hero.title, (v) => setC({ ...c, hero: { ...c.hero, title: v } }))}
        {text("hero.subtitle", "Subtitle", c.hero.subtitle, (v) => setC({ ...c, hero: { ...c.hero, subtitle: v } }))}
        <div className="grid gap-4 sm:grid-cols-2">{text("hero.ctaLabel", "Button text", c.hero.ctaLabel, (v) => setC({ ...c, hero: { ...c.hero, ctaLabel: v } }))}{text("hero.ctaHref", "Button link", c.hero.ctaHref, (v) => setC({ ...c, hero: { ...c.hero, ctaHref: v } }), "A page on your store, like /products")}</div>
      </FieldGroup></CardContent></Card>
      <Card><CardHeader><CardTitle>Sections</CardTitle><CardDescription>Choose what shows below the banner and in what order.</CardDescription></CardHeader><CardContent>
        <ul className="flex flex-col divide-y rounded-lg border">{c.sections.map((s, i) => (
          <li key={s.type} className="flex items-center justify-between gap-3 p-3 text-sm">
            <span className="font-medium">{NAME[s.type]}</span>
            <div className="flex items-center gap-1">
              <Button size="icon-sm" variant="ghost" aria-label={`Move ${NAME[s.type]} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpIcon /></Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Move ${NAME[s.type]} down`} disabled={i === c.sections.length - 1} onClick={() => move(i, 1)}><ArrowDownIcon /></Button>
              <Switch aria-label={`Show ${NAME[s.type]}`} checked={s.visible} onCheckedChange={(v: boolean) => setC({ ...c, sections: c.sections.map((x, k) => (k === i ? { ...x, visible: v } : x)) })} />
            </div>
          </li>
        ))}</ul>
      </CardContent></Card>
      <div className="flex flex-wrap gap-2"><Button onClick={() => save(false)}>Save draft</Button><Button variant="secondary" onClick={() => save(true)}>Save &amp; publish</Button>
        {hasChanges && <Button variant="ghost" onClick={async () => { const r = await api("/admin/home/discard", { body: {} }); if (r.ok) { toast.success("Changes discarded"); notifyAdminChanged(); router.refresh() } }}>Discard changes</Button>}</div>
    </div>
  )
}
