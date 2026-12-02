# SimpleFood: the website

The shop's website: Next.js 16 (App Router), React 19, react-query 5, zustand 5, Formik and yup, Sass and Tailwind 4. Its data, accounts and images live in Supabase (`../supabase`); the shop's staff edit them in the admin app (`../admin`).

## Getting started

```bash
nvm use                       # Node 24 (.nvmrc)
(cd .. && npm ci && npm run db:start)   # the local Supabase stack (Docker)
cp .env.example .env.local    # then fill in the keys from `npx supabase status`
npm ci
npm run dev                   # http://localhost:3000
```

Emails (sign-up, reset, orders, contact) land in the local stack's Mailpit: http://127.0.0.1:54324.

## Scripts

| Script              | What it does                            |
| ------------------- | --------------------------------------- |
| `npm run dev`       | Development server                      |
| `npm run build`     | Production build (`output: standalone`) |
| `npm run lint`      | ESLint (Next's rules)                   |
| `npm run typecheck` | TypeScript                              |
| `npm test`          | Jest                                    |

The database types (`src/shared/api/database.types.ts`) are generated from the migrations: `npm run db:types` at the repo root.

## Configuration

See `.env.example` for each variable.

| Variable                                                           | Used for                                                              |
| ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Every Supabase call; public (inlined into the browser bundle)         |
| `SUPABASE_SECRET_KEY`                                              | Server only: the order and contact route handlers' RPCs               |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`               | The "I'm not a robot" check (Cloudflare Turnstile); test keys locally |
| `CRON_SECRET`                                                      | `/api/keep-alive`, called daily by Vercel Cron                        |
| `MAIL_*`, `SMTP_*`                                                 | Order and contact emails (`src/shared/lib/mail`)                      |

## How it talks to Supabase

- **Three clients** (`src/shared/supabase/`):
  - `publicClient()`: no session, for public content (settings, menus, pages, the blog). Everyone, staff included, sees what an anonymous visitor sees.
  - `supabase()` (browser) and `createClient()` (server, `server.ts`): the signed-in user's session, kept in cookies. For auth and the user's own profile and orders.
  - `adminClient()` (server only, the secret key): only the route handlers' RPCs.
- **Sessions:** supabase-js keeps the session in cookies and refreshes it; `proxy.ts` refreshes it for server code. `SessionBootstrap` follows `onAuthStateChange` and loads the profile into the user store.
- **Email links** (confirmation, reset, email change) lead to `/auth/confirm`, which verifies the link and redirects (to a path on this site only).
- **Trusted writes:** orders and contact messages go to the site's own route handlers (`app/api/orders`, `app/api/contact`): captcha, rate limit, validation, then the database function, then the emails (`after()`).
- **Errors:** everything throws `ApiError` (`status`, `code`, `details`); Supabase's errors are converted (`toApiError`). `errorMessage()` / `fieldErrors()` (`src/shared/api/errors.ts`) turn them into Ukrainian text or Formik field errors.
- **Pages** are loaded on the server first (`get_page`, sections resolved), so unknown or unpublished pages and posts get a real 404 (`notFoundOn404`).
- **HTML** written by staff is sanitized in the entity mappers (`src/shared/lib/sanitize.ts`) before any widget renders it.
- **Prices** are integer kopiykas everywhere; `formatPrice()` divides for display.
- **Images** live in the Storage bucket `media`; `MediaImage` renders one with its size and alt text, and `next/image` makes the sizes (pass `sizes`).

## Structure

Feature-Sliced Design under `src/` (the Next `app/` folder sits at the root and only routes):

```text
app/        routes; app/api/* are the route handlers, app/auth/confirm the email links
src/
  app/      providers, layouts, the session bootstrap
  pages/    page components
  widgets/  page blocks (header, sections, checkout form, account parts)
  features/ user actions: auth, placing an order, the contact form
  entities/ settings, menus, pages, blog, products, cart, orders, user
  shared/   types and errors, Supabase clients, session status, helpers, UI kit, styles
```

A slice's server-only code is exported from its `index.server.ts`, never from `index.ts` (which Client Components import).

## Deploy

Vercel (phase 9 of `../docs/supabase-migration-plan.md`). CI (`../.github/workflows/ci.yml`) runs lint, typecheck and Jest on every push and PR.
