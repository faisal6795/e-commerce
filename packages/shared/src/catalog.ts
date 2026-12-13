/** Public (storefront) catalog shapes. Built from live columns only; drafts never appear here. */
export type CategoryDto = { id: string; slug: string; name: string; imageKey: string | null; productCount: number }

export type ProductCardDto = {
  id: string
  slug: string
  title: string
  categoryName: string | null
  categorySlug: string | null
  image: string | null
  pricePaise: number
  compareAtPaise: number | null
  inStock: boolean
}

export type VariantDto = { id: string; title: string; options: Record<string, string>; pricePaise: number; compareAtPaise: number | null; inStock: boolean; lowStock: number | null; isDefault: boolean }

export type ProductDetailDto = Omit<ProductCardDto, "image"> & {
  description: string
  images: string[]
  lowStock: number | null
  /** One entry (the default) unless the store has the `product_variants` feature on. */
  variants: VariantDto[]
  related: ProductCardDto[]
}

export type PagedDto<T> = { items: T[]; total: number; page: number; pageSize: number; pages: number }

export const SORTS = ["newest", "price_asc", "price_desc", "name"] as const
export type Sort = (typeof SORTS)[number]
export const SORT_LABELS: Record<Sort, string> = { newest: "Newest", price_asc: "Price: low to high", price_desc: "Price: high to low", name: "Name: A–Z" }
export const PAGE_SIZE = 12

export type OrderStatus = "pending" | "paid" | "processing" | "shipped" | "delivered" | "cancelled" | "refunded"
export type OrderSummaryDto = { id: string; number: number; status: OrderStatus; totalPaise: number; createdAt: number; itemCount: number; firstTitle: string }
export type OrderDetailDto = OrderSummaryDto & {
  subtotalPaise: number; discountPaise: number; shippingPaise: number; taxPaise: number; trackingNumber: string | null
  shippingAddress: { fullName: string; phone: string; line1: string; line2?: string; city: string; state: string; postalCode: string }
  items: { title: string; variantTitle: string; quantity: number; unitPricePaise: number; image: string | null }[]
}
export type SavedAddressDto = { id: string; label: string | null; fullName: string; phone: string; line1: string; line2: string | null; city: string; state: string; postalCode: string; isDefault: boolean }
