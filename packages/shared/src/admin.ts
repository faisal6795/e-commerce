import { z } from "zod"

/** Product and category slugs: lowercase words joined by single hyphens. */
export const itemSlugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens").min(3, "At least 3 characters").max(80)
const imageKey = z.string().regex(/^[a-f0-9-]{36}\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/)

/** Everything an admin can edit on a product without it going live. Stock is NOT here (it changes with orders). */
export const productDraftSchema = z
  .object({
    title: z.string().trim().min(2, "Enter a product name").max(140),
    slug: itemSlugSchema,
    description: z.string().max(5000),
    categoryId: z.string().max(64).nullable(),
    imageKeys: z.array(imageKey).max(8),
    isFeatured: z.boolean(),
    variant: z.object({
      sku: z.string().trim().min(1, "Enter a SKU").max(60),
      pricePaise: z.number().int().min(0).max(100_000_000),
      compareAtPaise: z.number().int().min(0).max(100_000_000).nullable(),
      taxBps: z.number().int().min(0).max(2800),
    }),
  })
  .refine((d) => d.variant.compareAtPaise === null || d.variant.compareAtPaise > d.variant.pricePaise, { message: "Compare-at price must be higher than the price", path: ["variant", "compareAtPaise"] })
export type ProductDraft = z.infer<typeof productDraftSchema>

export const createProductSchema = z.intersection(productDraftSchema, z.object({ stock: z.number().int().min(0).max(1_000_000) }))
export const stockAdjustSchema = z.object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, "Enter a non-zero amount") })

export const categoryDraftSchema = z.object({ name: z.string().trim().min(2, "Enter a name").max(60), slug: itemSlugSchema, position: z.number().int().min(0).max(999) })
export type CategoryDraft = z.infer<typeof categoryDraftSchema>

export type ProductStatus = "unpublished" | "live" | "changes" | "offline"
export type AdminProductRow = {
  id: string; status: ProductStatus; title: string; slug: string; pricePaise: number; stock: number; reserved: number
  categoryId: string | null; image: string | null; hasChanges: boolean; updatedAt: number
}
export type AdminProductDetail = { id: string; status: ProductStatus; variantId: string; live: ProductDraft; draft: ProductDraft | null; effective: ProductDraft; stock: number; reserved: number }
export type AdminCategoryRow = { id: string; status: "unpublished" | "live" | "changes"; name: string; slug: string; position: number; productCount: number; hasChanges: boolean }
export type PublishResult = { published: string[]; skipped: { id: string; title: string; reason: string }[] }

export const couponSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "3-30 letters, numbers, - or _"),
    type: z.enum(["percent", "fixed"]),
    value: z.number().int().min(1, "Enter a value"),
    minSubtotalPaise: z.number().int().min(0).max(100_000_000),
    maxUses: z.number().int().min(1).max(1_000_000).nullable(),
    startsAt: z.number().int().nullable(),
    expiresAt: z.number().int().nullable(),
    isActive: z.boolean(),
  })
  .refine((c) => c.type !== "percent" || c.value <= 90, { message: "Percent discounts can be at most 90%", path: ["value"] })
  .refine((c) => c.startsAt === null || c.expiresAt === null || c.expiresAt > c.startsAt, { message: "End date must be after the start date", path: ["expiresAt"] })
export type CouponInput = z.infer<typeof couponSchema>
export type CouponDto = CouponInput & { id: string; usedCount: number }

export const applyCouponSchema = z.object({ code: z.string().trim().min(1).max(40) })
export const reviewSchema = z.object({ productSlug: z.string().min(1).max(100), rating: z.number().int().min(1).max(5), title: z.string().trim().max(100).optional(), body: z.string().trim().max(2000).optional() })
export const reviewStatusSchema = z.object({ status: z.enum(["approved", "rejected", "pending"]) })
export type ReviewDto = { id: string; rating: number; title: string | null; body: string | null; author: string; isVerifiedBuyer: boolean; createdAt: number }
export type ReviewSummary = { average: number; count: number; distribution: Record<1 | 2 | 3 | 4 | 5, number> }

export const variantSchema = z.object({
  title: z.string().trim().min(1, "Enter a name like Large / Blue").max(60),
  options: z.record(z.string().trim().min(1).max(30), z.string().trim().min(1).max(30)).default({}),
  sku: z.string().trim().min(1, "Enter a SKU").max(60),
  pricePaise: z.number().int().min(0).max(100_000_000),
  compareAtPaise: z.number().int().min(0).max(100_000_000).nullable(),
  taxBps: z.number().int().min(0).max(2800),
  lowStockThreshold: z.number().int().min(0).max(100_000),
})
export const createVariantSchema = variantSchema.extend({ stock: z.number().int().min(0).max(1_000_000) })
export type AdminVariantDto = { id: string; title: string; options: Record<string, string>; sku: string; pricePaise: number; compareAtPaise: number | null; taxBps: number; stock: number; lowStockThreshold: number; isDefault: boolean }

export const SECTION_TYPES = ["categories", "featured", "new"] as const
export const homeConfigSchema = z.object({
  announcement: z.string().trim().max(160),
  hero: z.object({
    title: z.string().trim().min(2, "Enter a headline").max(120),
    subtitle: z.string().trim().max(240),
    ctaLabel: z.string().trim().min(1).max(30),
    ctaHref: z.string().trim().regex(/^\/(?!\/)[A-Za-z0-9\-._~/?=&%#]*$/, "Use a path on your store, like /products"),
  }),
  sections: z.array(z.object({ type: z.enum(SECTION_TYPES), visible: z.boolean() })).length(3).refine((s) => new Set(s.map((x) => x.type)).size === 3, "Each section once"),
})
export type HomeConfig = z.infer<typeof homeConfigSchema>
export const DEFAULT_HOME = (storeName: string): HomeConfig => ({
  announcement: "",
  hero: { title: `Everyday essentials from ${storeName}`, subtitle: "Quality products at fair prices, delivered to your door.", ctaLabel: "Shop all products", ctaHref: "/products" },
  sections: [{ type: "categories", visible: true }, { type: "featured", visible: true }, { type: "new", visible: true }],
})

export const viewStoreSchema = z.object({ storeId: z.string().min(10).max(64) })
export const customerStatusSchema = z.object({ status: z.enum(["active", "blocked"]) })
