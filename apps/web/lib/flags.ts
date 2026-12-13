import "server-only"
import { FLAGS, FLAG_KEYS, type FlagKey, type FlagState } from "@ecom/shared"
import { STORE_SLUG } from "@/lib/api"
import { serverApi } from "@/lib/server-api"

const API_URL = process.env.API_URL ?? "http://localhost:8791"
const OFF = Object.fromEntries(FLAG_KEYS.map((k) => [k, FLAGS[k].default])) as FlagState

/** Storefront flags for this deployment's store. Cached briefly; fails closed (registry defaults) if the API is unreachable. */
export async function getStoreFlags(): Promise<FlagState> {
  try {
    const res = await fetch(`${API_URL}/flags`, { headers: { "x-store-slug": STORE_SLUG }, next: { revalidate: 15 } })
    return res.ok ? ((await res.json()) as { flags: FlagState }).flags : OFF
  } catch {
    return OFF
  }
}

/** Flags for the signed-in admin's store (never cached: it reflects the session). */
export async function getAdminFlags(): Promise<FlagState> {
  const { data } = await serverApi<{ flags: FlagState }>("/admin/flags")
  return data?.flags ?? OFF
}

export const isStoreFlagOn = async (key: FlagKey) => (await getStoreFlags())[key]
