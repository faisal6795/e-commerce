// Types the bindings seen by tests (`env` from cloudflare:workers).
declare namespace Cloudflare {
  interface Env {
    DB: D1Database
    IMAGES: R2Bucket
    APP_URL: string
    SESSION_SECRET: string
    TEST_MIGRATIONS: { name: string; queries: string[] }[]
  }
}
