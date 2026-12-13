# E-commerce platform

Multi-store e-commerce for India (INR, GST-inclusive prices, Razorpay). Roles: **superadmin** (platform owner),
**admin** (one store's seller), **buyer** (store customer). Non-core features are feature flags the superadmin
switches per store.

- `apps/web` - Next.js + shadcn/ui storefront, admin and superadmin. Theme: `apps/web/theme/theme.css` (single file).
- `apps/api` - Hono API on Cloudflare Workers with D1 (SQLite) and R2.
- `packages/shared` - schemas, money/pricing, feature-flag registry shared by both.

## Run locally
```bash
npm install
cp .env.example .env              # fill in values; never commit .env
node --env-file=.env scripts/sync-env.mjs
cd apps/api && npm run db:migrate:local && cd ../..
node --env-file=.env scripts/seed.mjs && npm run db:seed:local -w apps/api   # demo store + 31 products + superadmin
npm run dev -w apps/api           # http://localhost:8791
npm run dev:web                   # http://localhost:3000
```
Without `BREVO_API_KEY`, emails are printed in the API terminal (verification and reset links work in dev).
Without Razorpay keys, the Pay step says payments are unavailable.

## Checks
`npm test` (API, runs in the Workers runtime) - `npm run typecheck` - `npm run check:theme` (no raw colours outside the theme file).

Deploying: see [DEPLOY.md](DEPLOY.md).
