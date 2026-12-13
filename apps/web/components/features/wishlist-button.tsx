"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { HeartIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api"

export function WishlistButton({ slug }: { slug: string }) {
  const router = useRouter()
  const [saved, setSaved] = useState<boolean | null>(null)
  useEffect(() => { api<{ saved: boolean }>(`/wishlist/has/${slug}`).then((r) => setSaved(r.ok ? r.data.saved : false)) }, [slug])
  async function toggle() {
    if (saved === null) return
    const r = await api<{ saved: boolean }>(`/wishlist/${slug}`, { method: saved ? "DELETE" : "PUT", body: saved ? undefined : {} })
    if (r.ok) { setSaved(r.data.saved); toast.success(r.data.saved ? "Saved to your wishlist" : "Removed from wishlist"); return }
    if (r.status === 401) router.push(`/login?next=${encodeURIComponent(`/products/${slug}`)}`)
    else toast.error(r.message)
  }
  return <Button variant="outline" size="lg" aria-pressed={!!saved} aria-label={saved ? "Remove from wishlist" : "Save to wishlist"} onClick={toggle}><HeartIcon data-icon="inline-start" className={saved ? "fill-current" : ""} />{saved ? "Saved" : "Wishlist"}</Button>
}
