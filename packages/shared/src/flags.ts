/**
 * Registry of non-primary features. Primary features (catalog, cart, checkout,
 * payment, auth, orders, publish) have no flag. Flags are toggled per store by
 * superadmin only. A missing store override falls back to `default`.
 */
export const FLAGS = {
  coupons: { label: "Coupons & discounts", default: false },
  reviews: { label: "Product reviews", default: false },
  wishlist: { label: "Wishlist", default: false },
  product_variants: { label: "Product variants", default: false },
  advanced_shipping_tax: { label: "Advanced shipping & tax rules", default: false },
  low_stock_alerts: { label: "Low-stock alerts", default: false },
  order_status_emails: { label: "Shipped/delivered emails", default: false },
  sales_dashboard: { label: "Sales dashboard", default: false },
  homepage_builder: { label: "Homepage builder", default: false },
  customer_management: { label: "Customer management", default: false },
  admin_audit_log: { label: "Admin audit log", default: false },
} as const

export type FlagKey = keyof typeof FLAGS
export const FLAG_KEYS = Object.keys(FLAGS) as FlagKey[]

export type FlagState = Record<FlagKey, boolean>
export const isFlagKey = (k: string): k is FlagKey => Object.hasOwn(FLAGS, k)
