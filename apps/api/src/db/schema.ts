import { sql } from "drizzle-orm"
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"

// Conventions
// - ids: random text (crypto.randomUUID) so URLs cannot be enumerated across tenants
// - money: integer paise; tax: basis points (1800 = 18%)
// - times: integer unix ms
// - catalog rows carry live columns + `draft` JSON; storefront reads live columns only (see publish)
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID())
const createdAt = () => integer("created_at").notNull().$defaultFn(() => Date.now())
const updatedAt = () => integer("updated_at").notNull().$defaultFn(() => Date.now())

export const stores = sqliteTable("stores", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  supportEmail: text("support_email"),
  gstin: text("gstin"),
  flatShippingPaise: integer("flat_shipping_paise").notNull().default(0),
  freeShippingOverPaise: integer("free_shipping_over_paise"),
  defaultTaxBps: integer("default_tax_bps").notNull().default(1800),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

/** Staff = superadmin (store_id NULL) and store admins. Email is globally unique. */
export const staff = sqliteTable(
  "staff",
  {
    id: id(),
    storeId: text("store_id").references(() => stores.id, { onDelete: "cascade" }),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    role: text("role", { enum: ["superadmin", "admin"] }).notNull(),
    status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
    emailVerifiedAt: integer("email_verified_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("staff_store_idx").on(t.storeId),
    check("staff_role_store", sql`(${t.role} = 'superadmin' AND ${t.storeId} IS NULL) OR (${t.role} = 'admin' AND ${t.storeId} IS NOT NULL)`),
  ],
)

/** Buyers are scoped to a store: same email can register separately on two stores. */
export const customers = sqliteTable(
  "customers",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    status: text("status", { enum: ["active", "blocked"] }).notNull().default("active"),
    emailVerifiedAt: integer("email_verified_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("customers_store_email").on(t.storeId, t.email)],
)

/** DB-backed sessions. Only a hash of the cookie token is stored. */
export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    principalType: text("principal_type", { enum: ["staff", "customer"] }).notNull(),
    principalId: text("principal_id").notNull(),
    storeId: text("store_id"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_principal_idx").on(t.principalType, t.principalId), index("sessions_expiry_idx").on(t.expiresAt)],
)

/** Email verification, password reset, admin invite. Single use, hashed, expiring. */
export const authTokens = sqliteTable(
  "auth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    purpose: text("purpose", { enum: ["verify_email", "reset_password", "invite"] }).notNull(),
    principalType: text("principal_type", { enum: ["staff", "customer"] }).notNull(),
    principalId: text("principal_id").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("auth_tokens_principal_idx").on(t.principalType, t.principalId, t.purpose)],
)

export const addresses = sqliteTable(
  "addresses",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    label: text("label"),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2"),
    city: text("city").notNull(),
    state: text("state").notNull(),
    postalCode: text("postal_code").notNull(),
    country: text("country").notNull().default("IN"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("addresses_customer_idx").on(t.customerId)],
)

export const categories = sqliteTable(
  "categories",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    parentId: text("parent_id"),
    position: integer("position").notNull().default(0),
    imageKey: text("image_key"),
    isPublished: integer("is_published", { mode: "boolean" }).notNull().default(false),
    draft: text("draft", { mode: "json" }),
    publishedAt: integer("published_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("categories_store_slug").on(t.storeId, t.slug)],
)

export const products = sqliteTable(
  "products",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** R2 object keys, first is the cover image. */
    imageKeys: text("image_keys", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    isPublished: integer("is_published", { mode: "boolean" }).notNull().default(false),
    isFeatured: integer("is_featured", { mode: "boolean" }).notNull().default(false),
    /** Unpublished edits. NULL = no pending changes. */
    draft: text("draft", { mode: "json" }),
    publishedAt: integer("published_at"),
    deletedAt: integer("deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("products_store_slug").on(t.storeId, t.slug),
    index("products_listing_idx").on(t.storeId, t.isPublished, t.categoryId),
  ],
)

/**
 * Every product has at least one variant (the default). Cart, order and stock always
 * reference a variant, so enabling the `product_variants` flag later needs no data migration.
 */
export const productVariants = sqliteTable(
  "product_variants",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    title: text("title").notNull().default("Default"),
    options: text("options", { mode: "json" }).$type<Record<string, string>>().notNull().default(sql`'{}'`),
    pricePaise: integer("price_paise").notNull(),
    compareAtPaise: integer("compare_at_paise"),
    taxBps: integer("tax_bps").notNull().default(1800),
    stock: integer("stock").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    position: integer("position").notNull().default(0),
    draft: text("draft", { mode: "json" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("variants_store_sku").on(t.storeId, t.sku),
    index("variants_product_idx").on(t.productId),
    check("variants_stock_nonneg", sql`${t.stock} >= 0`),
    check("variants_price_nonneg", sql`${t.pricePaise} >= 0`),
  ],
)

export const carts = sqliteTable(
  "carts",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id").references(() => customers.id, { onDelete: "set null" }),
    couponCode: text("coupon_code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("carts_customer_idx").on(t.customerId)],
)

export const cartItems = sqliteTable(
  "cart_items",
  {
    id: id(),
    cartId: text("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    variantId: text("variant_id").notNull().references(() => productVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [uniqueIndex("cart_items_cart_variant").on(t.cartId, t.variantId), check("cart_items_qty", sql`${t.quantity} > 0`)],
)

/** Per-store order numbers for display. Incremented in the same batch that inserts the order. */
export const orderCounters = sqliteTable("order_counters", {
  storeId: text("store_id").primaryKey().references(() => stores.id, { onDelete: "cascade" }),
  nextNumber: integer("next_number").notNull().default(1001),
})

export const orders = sqliteTable(
  "orders",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "restrict" }),
    number: integer("number").notNull(),
    customerId: text("customer_id").references(() => customers.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    status: text("status", { enum: ["pending", "paid", "processing", "shipped", "delivered", "cancelled", "refunded"] })
      .notNull()
      .default("pending"),
    subtotalPaise: integer("subtotal_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    shippingPaise: integer("shipping_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    totalPaise: integer("total_paise").notNull(),
    couponCode: text("coupon_code"),
    shippingAddress: text("shipping_address", { mode: "json" }).notNull(),
    trackingNumber: text("tracking_number"),
    razorpayOrderId: text("razorpay_order_id").unique(),
    razorpayPaymentId: text("razorpay_payment_id").unique(),
    /** Unpaid orders past this time are cancelled by cron and stock is released. */
    expiresAt: integer("expires_at"),
    paidAt: integer("paid_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("orders_store_number").on(t.storeId, t.number),
    index("orders_customer_idx").on(t.customerId),
    index("orders_store_status_idx").on(t.storeId, t.status, t.createdAt),
    index("orders_expiry_idx").on(t.status, t.expiresAt),
  ],
)

/** Snapshot of what was bought: later catalog edits never change past orders. */
export const orderItems = sqliteTable(
  "order_items",
  {
    id: id(),
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    variantId: text("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title").notNull(),
    sku: text("sku").notNull(),
    imageKey: text("image_key"),
    unitPricePaise: integer("unit_price_paise").notNull(),
    taxBps: integer("tax_bps").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
)

/** Webhook dedupe: provider_event_id is unique, so a retried webhook is a no-op. */
export const paymentEvents = sqliteTable("payment_events", {
  id: id(),
  providerEventId: text("provider_event_id").notNull().unique(),
  type: text("type").notNull(),
  orderId: text("order_id"),
  payload: text("payload").notNull(),
  createdAt: createdAt(),
})

// ---- Tables for flagged features (created now so migration 0000 is complete; UI/API come in later phases) ----

export const storeFeatureFlags = sqliteTable(
  "store_feature_flags",
  {
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    updatedBy: text("updated_by"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("store_flags_pk").on(t.storeId, t.key)],
)

export const coupons = sqliteTable(
  "coupons",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    type: text("type", { enum: ["percent", "fixed"] }).notNull(),
    value: integer("value").notNull(),
    minSubtotalPaise: integer("min_subtotal_paise").notNull().default(0),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    startsAt: integer("starts_at"),
    expiresAt: integer("expires_at"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("coupons_store_code").on(t.storeId, t.code)],
)

export const reviews = sqliteTable(
  "reviews",
  {
    id: id(),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body"),
    isVerifiedBuyer: integer("is_verified_buyer", { mode: "boolean" }).notNull().default(false),
    status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull().default("pending"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("reviews_one_per_buyer").on(t.productId, t.customerId), check("reviews_rating", sql`${t.rating} BETWEEN 1 AND 5`)],
)

export const wishlistItems = sqliteTable(
  "wishlist_items",
  {
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    storeId: text("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("wishlist_pk").on(t.customerId, t.productId)],
)

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    storeId: text("store_id"),
    actorType: text("actor_type", { enum: ["staff", "customer", "system"] }).notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    meta: text("meta", { mode: "json" }),
    createdAt: createdAt(),
  },
  (t) => [index("audit_store_idx").on(t.storeId, t.createdAt)],
)

/** Fixed-window counters for auth/coupon endpoints. Old rows are purged by the cron job. */
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull(),
})

/** Homepage layout (flag: homepage_builder). Same draft/publish model as the catalog. */
export const homeConfig = sqliteTable("home_config", {
  storeId: text("store_id").primaryKey().references(() => stores.id, { onDelete: "cascade" }),
  live: text("live", { mode: "json" }),
  draft: text("draft", { mode: "json" }),
  updatedAt: updatedAt(),
})
