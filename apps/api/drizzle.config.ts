import { defineConfig } from "drizzle-kit"

// `generate` only needs the schema; output goes where wrangler reads D1 migrations.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations",
})
