import { z } from "zod"

// Shared by the API (enforcement) and the web forms (early feedback).
export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email").max(254)
// Max length bounds PBKDF2 work per request.
export const passwordSchema = z.string().min(8, "Use at least 8 characters").max(128)
export const nameSchema = z.string().trim().min(1, "Enter your name").max(100)
export const phoneSchema = z.string().trim().regex(/^[+0-9 ()-]{7,20}$/, "Enter a valid phone number")
export const slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/, "3-40 chars: letters, numbers, hyphens")

export const registerSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema, phone: phoneSchema.optional() })
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password").max(128) })
export const forgotPasswordSchema = z.object({ email: emailSchema })
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema })
export const tokenSchema = z.object({ token: z.string().min(20).max(200) })

export const createStoreSchema = z.object({
  name: z.string().trim().min(2, "Enter the store name").max(80),
  slug: slugSchema,
  adminEmail: emailSchema,
  adminName: nameSchema,
})
export const inviteAdminSchema = z.object({ email: emailSchema, name: nameSchema })
export const setStoreStatusSchema = z.object({ status: z.enum(["active", "suspended"]) })

export type Role = "superadmin" | "admin" | "buyer"

export const setFlagSchema = z.object({ enabled: z.boolean() })

export const addToCartSchema = z.object({ variantId: z.string().min(10).max(64), quantity: z.number().int().min(1).max(10).default(1) })
export const setQtySchema = z.object({ quantity: z.number().int().min(0).max(10) })

export const addressSchema = z.object({
  fullName: nameSchema,
  phone: phoneSchema,
  line1: z.string().trim().min(3, "Enter your address").max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2, "Enter your city").max(80),
  state: z.string().trim().min(2, "Enter your state").max(80),
  postalCode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code"),
})
export type AddressInput = z.infer<typeof addressSchema>
export const createOrderSchema = z.object({ address: addressSchema, saveAddress: z.boolean().optional() })
export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().min(20).max(128),
})

export const updateProfileSchema = z.object({ name: nameSchema, phone: z.union([phoneSchema, z.literal("")]).optional() })
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, "Enter your current password").max(128), newPassword: passwordSchema })
export const savedAddressSchema = addressSchema.extend({ label: z.string().trim().max(30).optional(), isDefault: z.boolean().optional() })
export const MAX_SAVED_ADDRESSES = 10
