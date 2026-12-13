// Generates apps/api/.seed/seed.sql (gitignored: it contains password hashes).
// Credentials come from the root .env: SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD,
// and optionally DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD.
// Run: node --env-file=.env scripts/seed.mjs && npm run db:seed:local -w apps/api
// Production: node --env-file=.env scripts/seed.mjs --superadmin-only  (then see DEPLOY.md)
import { mkdirSync, writeFileSync } from "node:fs"
import { hashPassword } from "../apps/api/src/crypto.ts"

const need = (k) => {
  const v = process.env[k]
  if (!v) { console.error(`Missing ${k} in .env`); process.exit(1) }
  return v
}
const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`)
const insert = (table, row) =>
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(q).join(", ")});`
const uid = () => crypto.randomUUID()
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
const now = Date.now()

const sql = []
const storeId = uid()

sql.push(insert("staff", {
  id: uid(), store_id: null, email: need("SUPERADMIN_EMAIL").toLowerCase(),
  password_hash: await hashPassword(need("SUPERADMIN_PASSWORD")),
  name: "Super Admin", role: "superadmin", status: "active", email_verified_at: now, created_at: now, updated_at: now,
}))

// Production: create ONLY the platform owner. Stores, admins and products are then made in the superadmin console.
if (process.argv.includes("--superadmin-only")) {
  mkdirSync("apps/api/.seed", { recursive: true })
  writeFileSync("apps/api/.seed/seed.sql", sql.join("\n") + "\n")
  console.log("Wrote apps/api/.seed/seed.sql (superadmin only)")
  process.exit(0)
}

sql.push(insert("stores", {
  id: storeId, slug: process.env.DEFAULT_STORE_SLUG || "demo", name: "Demo Store", status: "active",
  flat_shipping_paise: 4900, free_shipping_over_paise: 99900, default_tax_bps: 1800, created_at: now, updated_at: now,
}))
sql.push(insert("order_counters", { store_id: storeId, next_number: 1001 }))

if (process.env.DEMO_ADMIN_EMAIL && process.env.DEMO_ADMIN_PASSWORD) {
  sql.push(insert("staff", {
    id: uid(), store_id: storeId, email: process.env.DEMO_ADMIN_EMAIL.toLowerCase(),
    password_hash: await hashPassword(process.env.DEMO_ADMIN_PASSWORD),
    name: "Demo Admin", role: "admin", status: "active", email_verified_at: now, created_at: now, updated_at: now,
  }))
}

const catalog = {
  "Home & Kitchen": [["Stainless Steel Bottle", 79900], ["Ceramic Mug Set", 59900], ["Non-stick Fry Pan", 129900], ["Bamboo Cutting Board", 49900], ["Glass Storage Jars", 69900], ["Cotton Kitchen Towels", 34900], ["Electric Kettle", 149900]],
  "Electronics": [["Wireless Earbuds", 199900], ["Bluetooth Speaker", 249900], ["Power Bank 10000mAh", 149900], ["USB-C Fast Charger", 99900], ["Smart LED Bulb", 59900], ["Laptop Stand", 129900], ["Wireless Mouse", 79900]],
  "Fashion": [["Cotton Crew T-Shirt", 59900], ["Slim Fit Jeans", 169900], ["Canvas Sneakers", 199900], ["Leather Wallet", 99900], ["Everyday Backpack", 179900], ["Wool Beanie", 39900], ["Sports Socks (3 pack)", 29900]],
  "Beauty & Care": [["Vitamin C Serum", 79900], ["Daily Moisturiser", 54900], ["Herbal Shampoo", 44900], ["Sunscreen SPF 50", 59900], ["Beard Grooming Kit", 89900], ["Lip Balm Trio", 24900]],
  "Books & Stationery": [["Hardcover Notebook", 39900], ["Gel Pen Set (10)", 19900], ["Desk Planner 2027", 29900], ["Sketchbook A4", 34900]],
}

let n = 0
for (const [i, [catName, items]] of Object.entries(catalog).entries()) {
  const categoryId = uid()
  sql.push(insert("categories", {
    id: categoryId, store_id: storeId, slug: slugify(catName), name: catName, position: i,
    is_published: 1, published_at: now, created_at: now, updated_at: now,
  }))
  for (const [title, price] of items) {
    n++
    const productId = uid()
    sql.push(insert("products", {
      id: productId, store_id: storeId, slug: slugify(title), title, category_id: categoryId,
      description: `${title}. Quality you can rely on, delivered to your door.`,
      image_keys: "[]", is_published: 1, is_featured: n % 5 === 0 ? 1 : 0, published_at: now, created_at: now, updated_at: now,
    }))
    sql.push(insert("product_variants", {
      id: uid(), store_id: storeId, product_id: productId, sku: `DEMO-${String(n).padStart(4, "0")}`,
      title: "Default", options: "{}", price_paise: price, compare_at_paise: n % 3 === 0 ? Math.round(price * 1.25 / 100) * 100 : null,
      tax_bps: 1800, stock: 25 + (n * 7) % 60, is_default: 1, position: 0, created_at: now, updated_at: now,
    }))
  }
}

mkdirSync("apps/api/.seed", { recursive: true })
writeFileSync("apps/api/.seed/seed.sql", sql.join("\n") + "\n")
console.log(`Wrote apps/api/.seed/seed.sql (${n} products)`)
