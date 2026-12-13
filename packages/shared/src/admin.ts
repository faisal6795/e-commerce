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
