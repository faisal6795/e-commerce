import { notFound } from "next/navigation"
import type { CouponDto } from "@ecom/shared"
import { CouponsPanel } from "@/components/admin/coupons-panel"
import { serverApi } from "@/lib/server-api"

export default async function Page() {
  const { status, data } = await serverApi<{ coupons: CouponDto[] }>("/admin/coupons")
  if (status === 403) notFound()
  return <CouponsPanel coupons={data?.coupons ?? []} />
}
