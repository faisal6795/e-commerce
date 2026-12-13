import { revalidateTag } from "next/cache"
import { timingSafeEqual } from "node:crypto"

/**
 * Called by the API right after Publish. Outside /api on purpose (everything under /api is proxied to the Worker).
 * `expire: 0` means the next visitor gets fresh data instead of a stale copy.
 */
export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_SECRET
  const given = req.headers.get("x-revalidate-secret") ?? ""
  const ok = !!secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret))
  if (!ok) return Response.json({ error: "forbidden" }, { status: 403 })
  const { slug } = (await req.json().catch(() => ({}))) as { slug?: string }
  if (!slug || !/^[a-z0-9-]{1,80}$/.test(slug)) return Response.json({ error: "bad slug" }, { status: 400 })
  revalidateTag(`catalog:${slug}`, { expire: 0 })
  return Response.json({ ok: true })
}
