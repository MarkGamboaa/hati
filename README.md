# Hati

Minimalist, mobile-first Progressive Web App for splitting household bills (Meralco, DITO Broadband, water, groceries) and SPayLater installments between family members.

## Stack

- **Next.js 16** (App Router, Turbopack, React 19, TypeScript)
- **Supabase** (`@supabase/ssr`, Postgres with RLS on all tables, Google OAuth, `proxy.ts` session refresh with `getClaims()`)
- **Tailwind CSS v4** + **shadcn/ui** + **motion** (`motion/react`)
- **React Hook Form** + **Zod v4**
- **PWA** via `app/manifest.ts` and a minimal hand-written `public/sw.js`

## Setup

### 1. Environment variables

Copy `.env.example` to `.env.local` and fill in your Supabase project URL, publishable key, and a random `CRON_SECRET`:

```bash
cp .env.example .env.local
```

### 2. Database schema & first-time seed

1. Run [`supabase/migrations/20261225000000_init.sql`](supabase/migrations/20261225000000_init.sql) in the Supabase SQL Editor.
2. Edit [`supabase/seed.sql`](supabase/seed.sql) with your family's real Google emails and display names, then run it once in the Supabase SQL Editor.

All monetary values are stored as `BIGINT` integer centavos (`100 = ₱1.00`). Sign-ups are restricted to emails present in `allowed_emails` via a `BEFORE INSERT` trigger on `auth.users`.

### 3. Google OAuth

In your Supabase Dashboard:
1. **Authentication → Providers → Google**: enable Google and paste your Google Cloud OAuth Client ID and Secret.
2. **Google Cloud Console**: add `https://<your-project-ref>.supabase.co/auth/v1/callback` as an Authorized Redirect URI.
3. **Authentication → URL Configuration**: set Site URL to your Vercel domain (or `http://localhost:3000` for local dev) and add `/auth/callback` to Redirect URLs.

### 4. Run locally

```bash
npm install
npm run dev
```

### 5. Deploy on Vercel

Deploy to Vercel (Hobby plan) with the same environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `CRON_SECRET`). `vercel.json` configures a daily cron job calling `/api/keepalive` to prevent Supabase free-tier inactivity pauses.

## Scripts

- `npm run dev` — start development server
- `npm run build` — production build
- `npm run typecheck` — TypeScript check
- `npm run lint` — ESLint
- `npm test` — Vitest unit tests (centavo math, splits, netting, Messenger summary)
