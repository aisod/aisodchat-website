# AisodChat

## Before deploying this version

1. Apply [the usage migration](supabase/migrations/20261219123557_ai_usage_and_billing.sql), [the admin console migration](supabase/migrations/20261219184500_admin_console.sql) and [the quota reset permission](supabase/migrations/20261220051000_admin_quota_reset.sql) to the intended Supabase project after the initial schema. Production rejects AI calls with HTTP 503 if it cannot verify usage. The app uses its server-only Supabase secret for the counter and reads the signed-in user from Supabase Auth.
2. Set `SUPPORT_EMAIL` to a monitored mailbox and review [Terms](app/terms/page.tsx) and [Privacy](app/privacy/page.tsx) for your business and customers. The pages use `notifications@aisod.app` by default. Rebuild after changing the mailbox.
3. To offer Pro, set `NEXT_PUBLIC_APP_URL` to the canonical HTTPS origin, `STRIPE_SECRET_KEY` to the server key and `STRIPE_PRO_PRICE_ID` to a recurring price. Activate cancellation and payment updates in the Stripe customer portal. Keep test and live environments on separate Supabase projects so their Stripe customer IDs stay separate. Without Stripe configuration the app offers Free only.
4. To forward errors, set the server-only `SENTRY_DSN` for a hosted Sentry project. Without it, filter runtime logs for `aisod_error`. The reporter sends operation labels, exception types and optional status codes. Never pass private values or raw URLs as operation labels.
5. To enable the Admin Console at `/admin`, set the server-only `ADMIN_EMAILS` env var (comma-separated admin email addresses) or set `app_metadata.role = "admin"` on your Supabase Auth user. Admin routes enforce authorization on the server, never trust `user_metadata`, and never read private user chat messages or document content.

### How plans work

Settings → Account & Billing shows the current plan and daily usage. [Daily limits](lib/plans.ts) reset at 00:00 UTC. Chat and Canvas rewrites share a counter. Voice synthesis and automatic titles have separate counters. Each variation, edit and upscale uses one image. A model-triggered image uses a chat request plus the images it requests. A rejected batch spends no image allowance. Once the server accepts a request, stopping it or a provider failure does not refund usage.

Checkout creates a Stripe customer and stores its ID in admin-controlled Supabase Auth `app_metadata`. The server checks [Stripe subscriptions](https://docs.stripe.com/api/subscriptions/list) for linked customers on each usage check. Only active or trialing subscriptions containing the configured price grant Pro. The return URL just opens Settings. No webhook is required. If Stripe is unreachable, linked accounts receive a temporary error.

### Verification

- Run `node --test tests/usage.test.mjs` with Node 24. Tests replace outbound calls with fixtures. They need no keys.
- `npm run dev` uses in-memory counters for local preview. They reset on restart. To exercise the migration against a development project, set `AISOD_DATABASE_LIMITS=1`. Deployed production builds always use Postgres.
- Before accepting payments, verify checkout, payment failure and cancellation using Stripe test mode. Confirm the plan in Settings after each change. Development mode disables live checkout.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
