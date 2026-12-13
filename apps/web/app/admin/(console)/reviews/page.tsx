import { notFound } from "next/navigation"
import { ReviewsPanel } from "@/components/admin/reviews-panel"
import { serverApi } from "@/lib/server-api"

export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "pending" } = await searchParams
  const res = await serverApi<{ reviews: Parameters<typeof ReviewsPanel>[0]["reviews"] }>(`/admin/reviews?status=${encodeURIComponent(status)}`)
  if (res.status === 403) notFound()
  return <ReviewsPanel reviews={res.data?.reviews ?? []} status={status} />
}
