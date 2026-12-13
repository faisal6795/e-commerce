"use client"

import { useCallback, useEffect, useState } from "react"
import { BadgeCheckIcon, StarIcon } from "lucide-react"
import { toast } from "sonner"
import type { ReviewDto, ReviewSummary } from "@ecom/shared"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"

const Stars = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn("inline-flex", className)} role="img" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} className={cn("size-4", i <= Math.round(n) ? "fill-current" : "text-muted-foreground")} aria-hidden />)}</span>
)

export function ReviewsSection({ slug }: { slug: string }) {
  const [data, setData] = useState<{ reviews: ReviewDto[]; summary: ReviewSummary } | null>(null)
  const [mine, setMine] = useState<{ canReview: boolean; existingStatus: string | null } | null>(null)
  const [rating, setRating] = useState(0)
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")
  const load = useCallback(async () => {
    const r = await api<{ reviews: ReviewDto[]; summary: ReviewSummary }>(`/reviews/product/${slug}`)
    if (r.ok) setData(r.data)
    const m = await api<{ canReview: boolean; existingStatus: string | null }>(`/reviews/mine/${slug}`)
    setMine(m.ok ? m.data : null)
  }, [slug])
  useEffect(() => { void load() }, [load])
  if (!data) return null

  async function submit() {
    if (!rating) return void toast.error("Choose a star rating")
    const r = await api("/reviews", { body: { productSlug: slug, rating, title: title || undefined, body: text || undefined } })
    if (!r.ok) return void toast.error(r.message)
    toast.success("Thanks! Your review will appear once it's approved"); setRating(0); setTitle(""); setText(""); void load()
  }
  const { summary, reviews } = data
  return (
    <section aria-labelledby="reviews" className="flex flex-col gap-4">
      <h2 id="reviews" className="text-xl font-semibold">Customer reviews</h2>
      {summary.count > 0 ? <div className="flex items-center gap-2 text-sm"><Stars n={summary.average} /><span className="font-medium">{summary.average}</span><span className="text-muted-foreground">({summary.count} {summary.count === 1 ? "review" : "reviews"})</span></div> : <p className="text-sm text-muted-foreground">No reviews yet.</p>}
      <ul className="flex flex-col divide-y rounded-lg border">
        {reviews.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2"><Stars n={r.rating} /><span className="font-medium">{r.title}</span></div>
            {r.body && <p className="whitespace-pre-line text-muted-foreground">{r.body}</p>}
            <p className="flex items-center gap-1 text-xs text-muted-foreground">{r.author}{r.isVerifiedBuyer && <><BadgeCheckIcon className="size-3.5" aria-hidden />Verified buyer</>}</p>
          </li>
        ))}
      </ul>
      {mine?.canReview && (
        <div className="flex max-w-lg flex-col gap-3 rounded-lg border p-4">
          <p className="font-medium">Write a review</p>
          <div role="radiogroup" aria-label="Your rating" className="flex">{[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} star${i > 1 ? "s" : ""}`} onClick={() => setRating(i)} className="rounded p-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><StarIcon className={cn("size-6", i <= rating ? "fill-current" : "text-muted-foreground")} /></button>)}</div>
          <Field><FieldLabel htmlFor="rtitle">Headline (optional)</FieldLabel><Input id="rtitle" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field><FieldLabel htmlFor="rbody">Your review (optional)</FieldLabel><Textarea id="rbody" rows={4} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} /></Field>
          <div><Button onClick={submit}>Submit review</Button></div>
        </div>
      )}
      {mine?.existingStatus === "pending" && <p className="text-sm text-muted-foreground">Your review is waiting for approval.</p>}
    </section>
  )
}
