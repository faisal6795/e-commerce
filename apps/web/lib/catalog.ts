import "server-only"
import { connection } from "next/server"
import type { HomeConfig } from "@ecom/shared"
import type { CategoryDto, PagedDto, ProductCardDto, ProductDetailDto } from "@ecom/shared"
import { STORE_SLUG } from "@/lib/api"

const API_URL = process.env.API_URL ?? "http://localhost:8791"

/** Storefront reads: cached for a minute and tagged so Publish (phase 7) can revalidate instantly. */
async function get<T>(path: string): Promise<T | null> {
  await connection() // never prerender at build time: the build must not depend on a live API
  const res = await fetch(`${API_URL}/catalog${path}`, { headers: { "x-store-slug": STORE_SLUG }, next: { revalidate: 60, tags: [`catalog:${STORE_SLUG}`] } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Catalog request failed: ${res.status}`)
  return (await res.json()) as T
}

export const getHome = () => get<{ categories: CategoryDto[]; featured: ProductCardDto[]; newest: ProductCardDto[]; layout: HomeConfig }>("/home")
export const getCategories = async () => (await get<{ categories: CategoryDto[] }>("/categories"))?.categories ?? []
export const getProducts = (qs: URLSearchParams) => get<PagedDto<ProductCardDto>>(`/products?${qs}`)
export const getProduct = async (slug: string) => (await get<{ product: ProductDetailDto }>(`/products/${encodeURIComponent(slug)}`))?.product ?? null
