import path from "node:path"
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"))
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations, APP_URL: "http://localhost:3000", SESSION_SECRET: "test-secret-test-secret-test-secret", RAZORPAY_KEY_ID: "rzp_test_fake", RAZORPAY_KEY_SECRET: "fake-key-secret", RAZORPAY_WEBHOOK_SECRET: "fake-webhook-secret",
            // Hermetic: the plugin also loads apps/api/.dev.vars, so blank every outbound-service credential here.
            REVALIDATE_SECRET: "", BREVO_API_KEY: "", EMAIL_FROM: "", EMAIL_FROM_NAME: "" },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  }
})
