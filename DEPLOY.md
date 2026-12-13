# Deploying to Cloudflare (free plan is enough for ~100 monthly users)

Two Workers share one D1 database and two R2 buckets:

| Worker | What it runs | Folder |
|---|---|---|
| `ecom-api` | Hono API, cron (expires unpaid orders every 10 min) | `apps/api` |
| `ecom-web` | Next.js storefront + admin + superadmin (via OpenNext) | `apps/web` |

The browser only talks to `ecom-web`; it proxies `/api/*` to `ecom-api`, so cookies stay first-party.

## 0. You need
Cloudflare account, a domain on Cloudflare (needed: a Worker cannot call another Worker's `*.workers.dev`
address, so the API must have a custom domain, e.g. `api.example.com`), Razorpay account, Brevo account with a
verified sender. Log in once: `npx wrangler login`.

## 1. Resources
```bash
cd apps/api
npx wrangler d1 create ecom                      # copy database_id into apps/api/wrangler.jsonc AND apps/web/wrangler.jsonc
npx wrangler r2 bucket create ecom-images        # product photos
npx wrangler r2 bucket create ecom-web-cache     # Next.js page cache (what makes Publish refresh the storefront)
npm run db:migrate:remote                        # creates all tables
```

## 2. API
Edit `apps/api/wrangler.jsonc` `vars`: `APP_URL` (the shop's public URL), `EMAIL_FROM` (Brevo-verified sender), `EMAIL_FROM_NAME`.
```bash
cd apps/api
for k in SESSION_SECRET REVALIDATE_SECRET RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET BREVO_API_KEY; do npx wrangler secret put $k; done
npm run deploy
```
`SESSION_SECRET` / `REVALIDATE_SECRET`: use `openssl rand -hex 32`. `REVALIDATE_SECRET` must be identical on both Workers.
Then add the custom domain (Cloudflare dashboard → Workers → ecom-api → Settings → Domains).

## 3. Web
Edit `apps/web/wrangler.jsonc` `vars`: `API_URL` (the API's custom domain), `NEXT_PUBLIC_STORE_SLUG`, `NEXT_PUBLIC_STORE_NAME`.
`NEXT_PUBLIC_*` are baked in at build time, so also have them in the root `.env` and run `node --env-file=.env scripts/sync-env.mjs` first.
```bash
cd apps/web
npx wrangler secret put REVALIDATE_SECRET
npm run deploy        # builds, uploads, and creates the cache tables
```
Add the shop's custom domain to `ecom-web`. It must equal the API's `APP_URL`.

## 4. First superadmin (no demo data in production)
```bash
node --env-file=.env scripts/seed.mjs --superadmin-only     # needs SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD in .env
cd apps/api && npx wrangler d1 execute ecom --remote --file=.seed/seed.sql && rm -rf .seed
```
Sign in at `/admin/login`, create your store (its **slug must equal `NEXT_PUBLIC_STORE_SLUG`**) and invite its admin.
Change the superadmin password after first login, then remove `SUPERADMIN_PASSWORD` from `.env`.

## 5. Razorpay
Dashboard → Webhooks: URL `https://<api-domain>/webhooks/razorpay`, secret = `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured` and `order.paid`.
Test with test keys first (card `4111 1111 1111 1111`), then switch to live keys with `wrangler secret put`.

## 6. After deploying, check
- `https://<api-domain>/health` returns `{"ok":true}`.
- Place a test order; the confirmation page turns green and the email arrives (Brevo).
- In admin: change a price, confirm the storefront keeps the old one, press Publish, confirm it updates.
- A refused password shows the same message whether or not the email exists.

## Limits to know (Workers/D1 free plan)
- 10 ms CPU per request: password hashing (PBKDF2, 100k iterations) is ~7 ms locally. If login/register hit
  "exceeded CPU", lower `ITER` in `apps/api/src/crypto.ts` (existing hashes keep working) or move to Workers Paid ($5/mo).
- ~50 D1 queries per invocation: the order-expiry cron handles 15 orders per run for this reason.
- 100k requests/day per Worker, 5M D1 row reads/day, 100k writes/day, 10 GB R2 - far above 100 users.
- Brevo free: 300 emails/day and a "Sent with Brevo" footer.

## Day-2
- Database changes: `npm run db:generate -w apps/api`, commit the new file in `apps/api/migrations`, then `npm run db:migrate:remote -w apps/api`.
- Backups: `npx wrangler d1 export ecom --remote --output backup.sql` (D1 also has Time Travel for 30 days).
- Turning features on/off per store: Superadmin console → Features.
- Colours/fonts/radius: edit only `apps/web/theme/theme.css`.
