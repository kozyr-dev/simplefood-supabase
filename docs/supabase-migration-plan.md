# SimpleFood: NestJS API + VPS → Supabase + Vercel

## Context

Production since 2026-11-18 (see [api/docs/backend-migration-plan.md](../api/docs/backend-migration-plan.md), phase 9):

- **Site:** `frontend/`, Next 16.2 / React 19, Feature-Sliced Design, react-query, zustand, formik/yup. It runs under pm2 on the VPS.
- **API:** `api/`, NestJS 12, TypeORM 1 and Postgres 18, in Docker Compose on the same 1-vCPU VPS behind nginx (HestiaCP).
- **Admin:** `api/admin/`, react-admin 5.15 on MUI 9, served by the API at `/admin`.
- **Data:** 41 products, 14 categories, 9 pages, 2 blog posts, a few orders and users, and 221 media files (8 MB).

**The goal** is to keep the site and the admin, and replace the API and the VPS:

- **Supabase** provides Postgres, Auth, Storage and one Edge Function.
- **Vercel** hosts the site and the admin.

**This folder is a separate copy (user, 2026-11-20).** The original Nest/Next project keeps running and is never changed by this work. That covers:

- the live site and API (`simplefood.kozyr.info`, `api-simplefood.kozyr.info`), the VPS, and its database and files
- the local instances and their Docker volumes
- everything outside this folder

The Supabase version gets its own free Vercel domain (`<name>.vercel.app`, maybe a custom one later). There is **no cutover**. Imported customers keep their passwords, because the import copies their hashes.

### Isolation rules (apply to every phase)

- **I1 No connections to the original.** Never connect to the production or local Nest databases, the VPS, or the original GitHub repos. Data comes only from a dump file the user puts in `scripts/import/data/` (git-ignored), and from the copied `api/uploads/`. The import (phase 6) restores that file into a throwaway local Postgres 18 container and reads from there: a copy, not a Nest database.
- **I2 Never run `docker compose` in `api/`.** Its `name: simplefood` is the original's Compose project, so it would reuse the original's containers and its Postgres volume. The local Supabase stack uses its own `project_id`.
- **I3 New credentials everywhere:** a new Supabase project, a new Turnstile widget, new Vercel projects, and email-provider credentials of its own (Resend, S15). Nothing is copied from `api/.env`, `frontend/.env` or `info/`.
- **I4 No DNS changes** to `kozyr.info` unless the user decides on a custom domain later.
- **I5 Nested repos:** `api/.git` and `frontend/.git` have one `init` commit each and no remotes. They're removed, and the copy becomes one new repo. The originals keep their own history.

**What goes away:**

- **Auth code:** `auth/*`, `users/*` (passwords, account tokens), refresh tokens and the session route handlers.
- **Infrastructure and cross-cutting code:** media processing, mail transport, Swagger, logging, health checks, Docker, nginx, `deploy/` and the VPS itself.

**What gets rebuilt, in SQL:**

- **RLS:** the policies that replace the guards and roles.
- **Database functions (RPCs):** order pricing (`priceOrder`) and the page resolver.
- **Triggers:** status transitions (`canTransition`) and timestamps.
- **JSON-schema checks:** section data (`validateSectionData`).

From now on **RLS is the only security boundary**. Every policy gets a pgTAP test before go-live.

## Working mode

Same as the Nest plan (S3):

- **The user writes the code.** Claude guides each phase: what to build and why, the Supabase and Postgres concepts involved, and reference snippets when asked. Claude also reviews and debugs.
- **Claude does not implement phases** unless the user explicitly asks.
- **Tracking:** tick off phases in this file (`docs/supabase-migration-plan.md`). Record any deviations under the phase.
- **Baseline for every phase:**
  - strict TypeScript, lint and Prettier
  - migrations only (`supabase/migrations`), never edits in Studio that aren't captured in a migration
  - generated DB types
  - tests in CI

## Target architecture

```text
simplefood/                     one git repo (new), GitHub
  supabase/
    config.toml                 local stack, auth settings, hook, buckets
    migrations/                 the schema, RLS, functions, triggers (SQL)
    tests/                      pgTAP: RLS and RPC tests (`supabase test db`)
    functions/admin-users/      Edge Function (Deno): block / unblock accounts, reset links
    seed.sql                    local dev data
  frontend/                     Next 16 site → Vercel project #1
  admin/                        react-admin (moved from api/admin) → Vercel project #2 (static)
  scripts/import/               one-off data import: Nest Postgres → Supabase
  api/                          read-only reference while porting (never run: I2)
```

**Who talks to what:**

- **Browser to Supabase**, with the publishable key and the user's session:
  - public reads (catalog, blog, menus, settings, `get_page`)
  - auth calls (sign-in, sign-up, reset)
  - "my profile" and "my orders"
  - every admin read and write (react-admin over PostgREST)
- **Browser to Next route handlers**, for the two writes that need trust and rate limits: `POST /api/orders` and `POST /api/contact`.
  - The handlers use the **secret key** and call `place_order` / `submit_contact`, which only `service_role` may execute.
  - They also send the emails (SMTP: Mailpit locally, Resend in production; S15).
- **Next server components to Supabase** through `@supabase/ssr` (cookies). `proxy.ts` refreshes the session with `getClaims()`.
- **Admin to Edge Function `admin-users`**, for blocking and unblocking accounts and emailing reset links (needs the Auth admin API).
- **Supabase Auth's built-in mailer** (S15 addendum: team members' addresses only, 2 per hour), for signup confirmation, password reset and email change.

**Regions:** Supabase `eu-west-1` (Ireland; the project was created there, and a region can't be changed afterwards) and Vercel functions in `dub1` (Dublin), next to the database.

## Decisions

### Confirmed by the user (2026-11-20)

- **S1 Admin:** keep react-admin and switch it to the **`ra-supabase-core`** 4.x data and auth providers.
  - Use the core package only. `ra-supabase-ui-materialui` 4.0.0 peers on MUI ≤ 7, and the admin is on MUI 9; the admin already has its own `LoginPage`.
  - The admin is deployed as a static site.
- **S2 Hosting:** Vercel Hobby and Supabase Free. A daily keep-alive stops the Free project being paused.
- **S3 Working mode:** the user writes the code; Claude guides.

### Proposed by Claude, confirmed by the user (2026-11-20)

- **S4 One repo** with the layout above.
  - `api/admin` moves to `admin/` with its history (or a plain copy, since the new repo starts fresh).
  - `api/` stays in the repo, untouched, while porting, so its SQL and logic can be ported side by side.
- **S5 Naming.** The database stays snake_case, and the generated `Database` types are snake_case.
  - **Site:** each `entities/*/api/api.ts` maps rows to the existing camelCase types (`Product`, `Page`, …), so widgets and UI don't change.
  - **Admin:** it uses snake_case `source`s directly, a find-and-replace in `resources/*.tsx`.
- **S6 Trusted writes through route handlers** (`frontend/app/api/orders/route.ts`, `…/contact/route.ts`). Each handler does five things in turn:
  1. Checks the Turnstile token.
  2. Applies the rate limit.
  3. Validates with the existing yup fields (`src/shared/lib/validation.ts`).
  4. Calls the RPC as `service_role`, with the user id taken from `getClaims()` (or `null` for a guest).
  5. Sends the emails with `after()` from `next/server`.

  `place_order` and `submit_contact` are revoked from `anon` and `authenticated`, so the rate limits can't be bypassed through PostgREST.
- **S7 Same error shape for the site.** The handlers keep the API's `{error: {status, code, message, details?}}`.
  - `place_order` raises `PRODUCTS_UNAVAILABLE` with the bad lines as JSON in `detail`.
  - The handler maps it to 409, so the checkout code and `shared/api/errors.ts` stay as they are.
- **S8 Auth configuration:**
  - email and password, **Confirm email on**, minimum password length 8
  - **JWT expiry 900 s**, the same 15 min as today
  - **refresh-token reuse detection on** (Supabase default)
  - **secure email change** (both addresses confirm)
  - **secure password change** (reauthentication)
  - **Turnstile CAPTCHA** on sign-up, sign-in and reset
  - **PKCE email links**: templates link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=…`, and a route handler calls `verifyOtp` and redirects. No supabase.co links appear in emails.
- **S9 Roles:**
  - The `profiles.role` enum (`customer | editor | admin`) is copied into the JWT as `user_role` by a **Custom Access Token hook**.
  - The SQL helpers `has_role()` and `is_staff()` read `auth.jwt() ->> 'user_role'`.
  - Only admins can change a role (RLS plus column grants); the change takes effect at the user's next token refresh (≤ 15 min).
  - **Blocking** = an Auth ban (`ban_duration`) through the Edge Function. A banned user can't refresh, and their current access token expires within 15 min, as today.
- **S10 Media:**
  - **Bucket:** a public Storage bucket `media`. `file_size_limit` is 10 MB; `allowed_mime_types` are JPEG, PNG and WebP, so SVG is refused.
  - **Before upload:** the admin resizes to ≤ 2560 px and re-encodes in the browser, which strips EXIF and fixes orientation.
  - **The `media` table** keeps the metadata. `url` becomes `path` (the object key), `formats` is dropped, and `next/image` makes the sizes. Storage image transforms are Pro-only.
  - **Writes:** RLS on `storage.objects` lets only staff write to `media`.
- **S11 HTML** from staff is **sanitized when it's displayed**, not when it's saved. The allow-list from `api/src/common/html/sanitize.ts` (with `EMBED_HOSTS`) is ported to `frontend/src/shared/lib/sanitize.ts`. The entity mappers call it for:
  - product descriptions
  - the HTML section fields
- **S12 Section data:**
  - **Database check:** `page_section.data` is validated with `pg_jsonschema` on every write. A single function, `private.section_data_schema(type)`, returns one schema per type, ported from `api/src/content/entities/section-data.ts`. *(Built as a `BEFORE INSERT/UPDATE` trigger, not a CHECK: it refuses with SQLSTATE 23514 and the failing field in DETAIL, which the admin can show; a CHECK only names itself.)*
  - **Admin:** the forms keep their own validation.
  - **References:** they stay ids in jsonb, resolved in `get_page`.
- **S13 Blog excerpts:**
  - A new `blog_post.excerpt` column.
  - The admin computes it on save with `toExcerpt()`, ported from `api/src/blog/mappers/markdown-excerpt.ts`; the import fills it for existing posts.
  - Lists select `excerpt`, never `text`.
- **S14 Ids:**
  - **Existing uuids** are kept on import.
  - **New rows** default to `gen_random_uuid()`. The local stack runs PostgreSQL 17.12 (checked 2026-11-24), which has no `uuidv7()`. Imported v7 ids are ordinary uuids and keep their values. Lists order by `created_at, id`, so nothing depends on v7's time order.
  - **Users:** keep their ids, via `auth.admin.createUser({ id, … })`. Supabase documents UUID v4 for auth ids and ours are v7: if that's refused, let Auth assign ids and remap `customer_order.user_id` in the import.
- **S15 Emails:** *(Superseded by the addendum below: Supabase's built-in mailer for Auth, Resend for the shop's notifications.)* Mailgun for everything, finishing the open Nest step 9.4: the sending subdomain, SPF/DKIM, and tracking off (C4).
  - **Auth emails:** Supabase custom SMTP (`smtp.eu.mailgun.org:587` or `smtp.mailgun.org:587`).
  - **Order and contact emails:** the Mailgun HTTP API from the route handlers, using the templates ported from `api/src/orders/templates/order-emails.ts`, `contact/templates/contact-emails.ts` and `mail/templates/format.ts`.
  - **Language:** auth templates in Ukrainian.
- **S16 Rate limits** live in Postgres: a table `private.rate_limit` and a function `hit_rate_limit(key, max, window)`, executable by `service_role` only. They keep today's numbers:
  - orders: 10/hour per account (guests per IP)
  - contact: 5/hour per IP + email

  Auth limits use Supabase's built-in settings and CAPTCHA.
- **S17 No cutover** (user, 2026-11-20). Phase 9 is a deploy to a new Vercel domain. The original stays live, and the two never share data after the one-time import.
- **S15 addendum (decided by the user, 2026-11-30): Supabase's built-in mailer for Auth emails** ("just a learning project"). No custom SMTP, no Mailgun for Auth, no DNS change. Its limits (Supabase docs, checked 2026-11-30):
  - it only delivers to the **email addresses of the Supabase organization's team members**; other addresses fail with `email_address_not_authorized`
  - **2 emails per hour for the whole project**; over that, `429 over_email_send_rate_limit`
  - custom templates still work without custom SMTP

  **Consequences on the live site:**
  - a stranger's sign-up and password reset fail
  - imported customers can still sign in with their passwords (phase 6 marks them confirmed)
  - phase 7 shows a clear message for those two errors

  Switching to a custom SMTP sender later is a settings change, not a code change.

- **S15 addendum 2 (2026-12-11): Auth emails go through Resend's SMTP too.** The first `config push` was refused: the Free plan no longer accepts custom templates with the built-in mailer (`entitlement_required`, `auth.email_templates`). The site needs its own templates, because their links go to `/auth/confirm`. This replaces the limits above:
  - Auth emails reach **only the Resend account's own address** (`onboarding@resend.dev` is a test sender), instead of the team members' addresses
  - **30 emails per hour** instead of 2
  - a verified domain in Resend would lift the address limit: only `admin_email` changes, plus a DNS record (I4)

  **Order and contact emails** (decided by the user, 2026-12-01: phase 5's **option (a) with Resend**):
  - **Shop notifications only** (new order, contact message), through Resend's SMTP, to the shop's inbox. With Resend's test sender (`onboarding@resend.dev`), that inbox must be the Resend account's own address.
  - **No customer confirmations in production** (`MAIL_CUSTOMER_COPIES=false`): without a verified domain no provider can reach customers. The checkout success page shows the order.
  - Locally, all three emails go to Mailpit.

All S1–S17 decisions were confirmed by the user on 2026-11-20.

## What was checked (2026-11-20)

- **Supabase docs (Context7, `/supabase/supabase`):**
  - `@supabase/ssr` with Next 16: `proxy.ts` plus `getClaims()`, cookie `setAll` with cache headers, and publishable keys (`sb_publishable_…`).
  - The Custom Access Token hook and the RBAC `authorize()` pattern.
  - `auth.admin.createUser` with `password_hash` (bcrypt and Argon2) and a custom `id` (documented as UUID v4).
  - `pg_jsonschema` (`jsonb_matches_schema` in a CHECK).
  - Free plan: pauses after 7 days of low activity, 500 MB database, 1 GB storage, 5 GB egress; image transforms are Pro-only.
- **npm (2026-11-20):**
  - `@supabase/supabase-js` 2.119.2 and `@supabase/ssr` 0.12.7.
  - `ra-supabase` 4.0.0: `ra-supabase-core` peers on `ra-core ^5.8.0` (OK with 5.15); `ra-supabase-ui-materialui` peers on MUI `≤ 7` (not OK with MUI 9, hence S1).
- **Not verified yet** (check at the phase that needs it):
  - which Postgres version new Supabase projects get (S14)
  - whether Auth accepts v7 user ids (S14)
  - ~~the exact names of the "secure password change" and security-notification email settings (S8)~~ checked in phase 2: `secure_password_change`, `require_current_password`, `[auth.email.notification.password_changed|email_changed]`
  - ~~Vercel Hobby limits: cron frequency, the function region setting and image-optimization quota (S2, S10)~~ checked in phases 5 and 9: daily crons within the hour, any single region via `regions`, 5,000 image transformations a month
  - the `ra-supabase-core` provider options and how it handles views and RPCs (phase 8)

## Data model changes (vs. `api/src/database/migrations`)

Port every table, enum, check and index as SQL. Changes:

| Today | Supabase |
| --- | --- |
| `app_user` (`password_hash`, `email`, `blocked`, `email_verified_at`) | `auth.users` holds the email, password and confirmation. `public.profiles`: `id` → `auth.users(id)` on delete cascade, `name` (2–100), `phone`, `address` (≤ 500), `role`, `email` (a copy kept in sync by a trigger on `auth.users`, for the admin lists), timestamps |
| `refresh_token`, `account_token` | dropped (Auth) |
| `customer_order.user_id` → `app_user` | → `profiles(id)` on delete set null |
| `media.url`, `media.formats` | `media.path` (Storage key), no `formats` |
| `blog_post` | + `excerpt` (S13) |
| `page_section.data` CHECK `jsonb_typeof = 'object'` | + `jsonb_matches_schema(section_data_schema(type), data)` (S12) |
| `citext` extension | still needed only if a table keeps a citext column; `profiles.email` can be plain `text`, since Auth owns uniqueness |
| `updated_at` set by TypeORM | a `moddatetime` (or hand-written) trigger on every table |
| HTML with `src="/uploads/…"` | rewritten by the import to the Storage public URL |
| — | `private.rate_limit` (S16), optionally `audit_log` (phase 4) |

## Access matrix (RLS)

✓ = allowed, — = denied. "Own" = `user_id = auth.uid()` / `id = auth.uid()`. Staff = editor or admin.

| Table | anon | customer | editor | admin |
| --- | --- | --- | --- | --- |
| `site_settings`, `menu`, `menu_item`, `product_category`, `blog_category`, `media` | read | read | read, write | read, write |
| `product` | read (available) | read (available) | all | all |
| `page`, `page_section`, `blog_post` | read (`published_at <= now()`) | same | all | all |
| `profiles` | — | read own; update own `name`, `phone`, `address` (column grants) | read all | read all; change `role` via `set_user_role` (phase 3: a grant can't tell admins from customers) |
| `customer_order`, `order_item` | — (insert only via `place_order`) | read own | read; update `status` only (column grant + trigger) | same |
| `contact_submission` | — (insert only via `submit_contact`) | — | read; update `handled_at` | same, plus delete |
| `storage.objects` in `media` | read (public bucket) | read | write | write |
| `product_to_category`, `blog_post_to_category`, `page_section`, `order_item` | read: only when the parent row (`product`, `blog_post`, `page`, `customer_order`) is visible | same | all (`order_item`: read) | all (`order_item`: read) |

These are the editor and admin rights of Nest decision D6, unchanged.

## Phases

### 0. Setup

1. **Clean up the copy (I2, I5):**
   - Delete `api/.git` and `frontend/.git`.
   - Delete `frontend/.github/` (it deploys to the VPS over SSH) and `api/.github/` (it would run CI, deploy and uptime pings for the original if it ever ended up at the root).
   - Leave `api/docker-compose.yml` alone, and never run it (I2).
2. **Move the admin:** `api/admin` → `admin/`. Drop its `node_modules/` and `dist/`, then `npm ci` in `admin/`.
3. **Root files:**
   - `.gitignore`: `node_modules/`, `.env*` (except `.env.example`), `info/`, `api/uploads/`, `scripts/import/data/`, `coverage/`, `dist/`, `.next/`, `.DS_Store`, `supabase/.temp/`, `supabase/.branches/`. `info/` holds passwords.
   - `.nvmrc` (24).
   - `package.json` (private): `supabase` pinned as a dev dependency (3.2.0 on 2026-11-20), so the CLI is the same locally and in CI. Scripts: `db:start`, `db:stop`, `db:reset`, `db:test` and `db:types` (added in phase 1).
4. **Local Supabase stack:**
   - `npx supabase init`, then set `project_id = "simplefood-supabase"` in `supabase/config.toml`. Its containers are named after it, so they can't collide with the original's `simplefood` Compose project.
   - Start Docker Desktop, then `npm run db:start`. Studio is at `:54323`; the API, database and mail ports are printed.
   - Run `select version();` in Studio's SQL editor and record the result here (S14). **Result (2026-11-24):** PostgreSQL 17.12 locally, so new rows use `gen_random_uuid()`. Check that the remote project's version (dashboard → Database settings) is also 17.
5. **A first pgTAP test,** so `supabase test db` has something to run: `supabase/tests/database/000_smoke.test.sql` (`plan(1)`, `has_schema('public')`, `finish()`).
6. **Git:**
   - `git init -b main` at the root.
   - Check `git status --ignored`: `info/`, the `.env` files and `api/uploads/` must be ignored before the first `git add`.
   - Commit.
7. **GitHub:** a **new** private repo (I3), then push.
8. **CI** (`.github/workflows/ci.yml`), three jobs:
   - `db`: `npm ci` at the root, `npx supabase db start`, `npx supabase test db`
   - `frontend`: lint, typecheck, Jest
   - `admin`: lint, typecheck, Vitest

   The generated-types check comes in phase 1.
9. **Remote project:**
   - In the Supabase dashboard, create a new project: Free plan. Keep the database password in a password manager, not in `info/`.
   - `npx supabase login`, then `npx supabase link --project-ref <ref>`. Nothing is pushed yet.
10. **Done when:**
    - the local stack starts, and `npm run db:test` passes
    - the repo has no nested `.git` and no secrets
    - CI is green on GitHub
    - the remote project is linked

- ✅ **Done (2026-11-24):**
  - **Repo:** `kozyr-dev/simplefood-supabase`, **public** (the user's choice: a learning project). It includes `api/docs/backend-migration-plan.md` with the VPS inventory.
  - **Copy cleaned up:** the nested repos and the VPS workflows removed; the admin moved to `admin/`.
  - **Root files:** `.gitignore`, `.nvmrc` and `package.json` (Supabase CLI 3.2.0 pinned).
  - **Local stack:** `project_id = "simplefood-supabase"`, Postgres 17.12; the pgTAP smoke test passes.
  - **CI:** `db`, `frontend` and `admin` jobs, green.
  - **Remote project:** `simplefood` (`tgwshauhfpvkeunwxfty`), Free plan, **eu-west-1**, Postgres 17.12.0; linked, with no migrations yet.
  - **MCP:** the Supabase server in `.mcp.json` (project scope, `read_only=true`, docs, database, debugging, development and functions).
  - **Deviations:**
    - The project's region is eu-west-1, not Frankfurt, so Vercel uses `dub1`.
    - The repo is public, not private.
  - **Carried over:** CLI 3.3.0 is available (bump the pin when convenient); delete `frontend/.next/` (an old VPS build that causes a Jest haste warning locally).

### 1. Schema

1. Port the migrations, one Supabase migration per domain:
   - media, catalog, settings and menus, blog, pages and sections, orders, contact
   - the same names, checks, enums and indexes as the TypeORM migrations, with the changes listed under "Data model changes"
2. `profiles`, plus two triggers on `auth.users`:
   - `handle_new_user` (insert a profile, `name` from `raw_user_meta_data`)
   - an email-sync trigger
3. `updated_at` triggers.
4. `section_data_schema(type)` and the CHECK on `page_section.data`. Port every rule from `section-data.ts`:
   - patterns: `ANCHOR_ID`, `CLASS_NAMES`, `HEX_COLOR`
   - conditional requirements (`source = category` needs `categoryId`)
   - `maxLength` values
   - https-only video URLs
5. `seed.sql`: a small set of local dev data (settings, the three menus, a few products, the `home` page).
6. Generate types into `frontend/src/shared/api/database.types.ts` and `admin/src/database.types.ts`.
7. **Done when:** `supabase db reset` runs clean, and the pgTAP schema tests cover the checks (bad section data, a delivery order without an address, a mismatched `line_total`).

- ✅ **Done (2026-11-30)**, implemented by Claude at the user's request:
  - **Migrations** (`supabase/migrations/2026113010xxxx_*.sql`, 9 files):
    - `extensions_and_private_schema`: `moddatetime`, `pg_jsonschema` and the schema `private`
    - one migration each for `media`, `catalog`, `settings_and_menus`, `blog`, `pages_and_sections`, `profiles`, `orders` and `contact`
    - same tables, enums, checks and index names as the TypeORM migrations, with the changes under "Data model changes"
  - **Section data:** `private.section_data_schema(type)` holds the 10 JSON Schemas, and the trigger `validate_data` calls `private.validate_page_section_data()` (S12). Optional keys accept `null` as well as a missing key: `@IsOptional()` did, and react-admin sends `null` for a cleared field. Errors read like `"red" does not match "^#[0-9a-fA-F]{6}$"`.
  - **Profiles:**
    - `public.profiles` (`name`, `phone`, `address`, `role`, plus read-only copies of `email`, `email_confirmed_at` and `banned_until`)
    - `private.handle_new_user()` on `auth.users` insert. The name comes from the sign-up metadata, trimmed; otherwise from the email's local part; otherwise "Користувач".
    - `private.sync_profile_from_auth()` on email, confirmation or ban changes
    - Verified through the real local Auth API: sign-up, ban, email change and delete.
  - **`updated_at`:** `extensions.moddatetime` on all 14 tables that have it.
  - **`seed.sql`:** settings, three menus, 3 categories, 6 products (one unavailable), blog posts (published and draft), pages `home`, `about` and `delivery` (a draft) with sections of 7 types, and two contact messages. No accounts yet (phase 2).
  - **Tests** (`supabase/tests/database/001`–`004`, 66 assertions, pass with and without the seed):
    - the table list
    - RLS on everywhere
    - enums and foreign keys
    - every check
    - generated order numbers
    - `on delete` behaviour
    - `updated_at`
    - every section type, valid and invalid, also as role `authenticated`
    - profile creation and sync
  - **Types:**
    - `npm run db:types` runs `scripts/db-types.mjs`: `supabase gen types`, formatted with each package's Prettier config, into `frontend/src/shared/api/database.types.ts` and `admin/src/database.types.ts`.
    - CI checks they're current, and runs `supabase db lint --fail-on warning`.
  - **Deviations:**
    - **RLS is enabled in phase 1,** not phase 3; tables are deny-all until the policies exist.
    - **DTO-only rules became database checks,** because the admin and the profile form now write straight to the tables:
      - slugs (`^[a-z0-9]+(-[a-z0-9]+)*$`)
      - non-empty names and titles
      - price, weight, calories and position limits
      - menu-item links (no `javascript:`/`data:`/`vbscript:`) and class names
      - https-only social URLs
      - blog text 1–100 000 characters
      - media `folder`
      - `PHONE_PATTERN` on profiles and orders
    - **Indexes:**
      - foreign-key indexes added (`product.image_id`, the `seo_share_image_id` columns, `blog_post.image_id`)
      - the redundant `product_id` / `blog_post_id` indexes on the link tables dropped (the primary key covers them)
      - `IDX_menu_item_menu` and `IDX_page_section_page` now include `position`
    - **`citext`** isn't used (`profiles.email` is a plain copy; Auth owns uniqueness).
    - **The helper functions are `stable`,** not `immutable`: `jsonb_build_object` is STABLE (found by `db lint`).
  - **Fixed from phase 0:**
    - `admin/` had lost `api/.prettierrc` (single quotes) in the move, so `npm run format:check` failed on 33 files. `admin/.prettierrc` is restored, `.editorconfig` moved to the root, and the admin's format check is now in CI.
    - The admin's oxlint ignores the generated types.
  - **Carried over:**
    - the test accounts in `seed.sql` (phase 2, once the role hook exists)
    - running the security and performance advisors (MCP `get_advisors`) once something is pushed to the remote project

### 2. Auth

**Scope:** everything here runs and is tested against the **local** stack. The site's `/auth/confirm` route and the forms come in phase 7. The remote project's auth settings are set in phase 9 (step 2), together with SMTP.

**Checked (2026-11-30):**
- the Supabase docs (Context7): the auth hooks and RBAC guides, the email templates, password security
- the `config.toml` that CLI 3.2.0 generated
- npm: `@supabase/supabase-js` 2.120.0, `@supabase/ssr` 0.12.7

**Concepts (new to this project):**
- **Auth hook:** a Postgres function that Supabase Auth calls every time it issues an access token (sign-in, refresh). It gets `{user_id, claims, …}` and returns `{claims}`. Whatever it adds to `claims` ends up in the JWT, and RLS reads it with `auth.jwt()`.
- **Where a role must never come from:** `user_metadata` (`raw_user_meta_data`), because users can edit it themselves through `updateUser({ data })`. Roles live in `profiles.role` only. `handle_new_user` reading the *name* from it is fine.
- **The `role` claim** is Postgres's role (`authenticated`), so ours is called `user_role`.

1. **Migration `…_auth_roles.sql`: the access-token hook (S9).**
   - `private.custom_access_token_hook(event jsonb) returns jsonb`:
     - `stable`, `security definer`, `set search_path = ''`
     - reads `profiles.role` for `(event ->> 'user_id')::uuid`
     - sets `claims.user_role`; JSON `null` if there's no profile
     - returns the event with the new claims, keeping every other claim
     - must never raise: an error in the hook blocks every sign-in
   - **Placement:** in `private`, like the other internal functions, so it's never exposed through PostgREST. The docs put it in `public`; either works once execute is revoked.
   - **`security definer`** (owned by `postgres`, which owns `profiles`, so RLS doesn't filter it). This is the docs' self-hosting variant. The other docs variant (a `supabase_auth_admin` policy on `profiles`) would add a policy that every phase 3 test has to account for.
   - **Grants:**
     ```sql
     grant usage on schema private to supabase_auth_admin;
     grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin;
     revoke execute on function private.custom_access_token_hook(jsonb) from public, anon, authenticated;
     ```
   - **`config.toml`:**
     ```toml
     [auth.hook.custom_access_token]
     enabled = true
     uri = "pg-functions://postgres/private/custom_access_token_hook"
     ```
2. **Same migration: role helpers for the RLS policies.**
   - `public.has_role(r public.user_role) returns boolean`: `coalesce(auth.jwt() ->> 'user_role', '') = r::text`.
   - `public.is_staff()`: `has_role('editor') or has_role('admin')`.
   - Both `stable`, `set search_path = ''`, **`security invoker`**. They only read the JWT, never a table, so they don't need definer rights. They live in `public` because the policies run as `anon` / `authenticated`, which have no usage on `private`. Calling them as an RPC only tells callers their own role.
   - **Phase 3 tip:** write `(select public.is_staff())` in policies, so Postgres evaluates it once per query, not once per row.
   - Run `npm run db:types` afterwards: both functions appear in the generated `Functions`.
3. **`config.toml` `[auth]` (S8).**

   | Setting | Value | Why |
   |---|---|---|
   | `site_url` | `"http://localhost:3000"` | the links in emails; `next dev` serves on `localhost`, and cookies are per host, so use one name everywhere |
   | `additional_redirect_urls` | `["http://localhost:3000/**"]` | the templates use `{{ .SiteURL }}`, so this matters only for an explicit `redirectTo` |
   | `jwt_expiry` | `900` | 15 min, as today |
   | `enable_refresh_token_rotation` / `refresh_token_reuse_interval` | `true` / `10` | the defaults (reuse detection) |
   | `minimum_password_length` | `8` | `PASSWORD_MIN_LENGTH` in the API and the site |
   | `password_requirements` | `""` | the API had none |
   | `[auth.email] enable_confirmations` | `true` | |
   | `double_confirm_changes` | `true` | secure email change |
   | `secure_password_change` | `false` | see "deviation" below |
   | `require_current_password` | `true` | the account form already asks for the current password |
   | `max_frequency` | `"60s"` | the hosted default; stops resend spam |
   | `otp_expiry` | `3600` | 1 h, as the reset link today. One value covers all email links (max 86 400): the signup link drops from 48 h to 1 h, and the site gets a "send again" (`auth.resend`) in phase 7 |

   - **Deviation from S8 (password change):**
     - `secure_password_change` emails a one-time code (`reauthenticate()` → `nonce`), a new flow and template.
     - `require_current_password` (supabase-js ≥ 2.102: `updateUser({ password, current_password })`) keeps today's form.
     - A recovery-link session may set a password without the current one, which is what reset needs.
   - **Turnstile:** `[auth.captcha]` stays commented out until phase 7, when the forms send `captchaToken`. With it on, every sign-up and sign-in without a token fails, including the phase 2 smoke test. The widget is created in phase 7 (hostnames: `localhost` and the Vercel domain).
4. **Email templates, Ukrainian (S8, S15): `supabase/templates/*.html`.** Port the wording and layout from `api/src/users/templates/account-emails.ts` and `api/src/mail/templates/format.ts`.

   | `config.toml` section | File | Link / content |
   |---|---|---|
   | `[auth.email.template.confirmation]` | `confirmation.html` | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/account` |
   | `[auth.email.template.recovery]` | `recovery.html` | `…&type=recovery&next=/reset-password` |
   | `[auth.email.template.email_change]` | `email_change.html` | `…&type=email_change&next=/account`; may name `{{ .NewEmail }}` |
   | `[auth.email.template.magic_link]` | `magic_link.html` | `…&type=email&next=/account`. Unused by the site, but anyone can request one through the API, so it shouldn't go out in English with a supabase.co link |
   | `[auth.email.notification.password_changed]` | `password_changed.html` | today's `passwordChangedEmail` notice |
   | `[auth.email.notification.email_changed]` | `email_changed.html` | today's `emailChangedEmail`, sent to the old address. Like today, don't name the new address: leave `{{ .Email }}` out |

   - **Each template section** has `subject = "…"` and `content_path = "./supabase/templates/<file>.html"`. That path form is what CLI 3.2.0's generated comments use; newer docs show `./templates/…`, so check which one the CLI resolves (`db:stop` + `db:start`, then look at an email in Mailpit).
   - **Links:**
     - `next` is hard-coded per template, not taken from `{{ .RedirectTo }}`. Phase 7's `/auth/confirm` still accepts only a relative path (`/…`, not `//…`), so it can't be an open redirect.
     - No `{{ .ConfirmationURL }}`: it points at supabase.co.
   - **Trade-off:**
     - Today's links carry the token in `#token=` (never sent to a server).
     - `token_hash` is a query parameter, so it can reach Vercel's request logs.
     - It's single-use and spent within a second by `/auth/confirm`. Accept it.
   - **The email-change template:** with `double_confirm_changes`, both addresses get it. Check in Mailpit that both links verify.
   - Applying template or `config.toml` changes needs `npm run db:stop && npm run db:start`, not just `db:reset`.
5. **Mail (S15 addendum): a decision, nothing to configure yet.** Locally, Auth sends everything to **Mailpit** (`[local_smtp]`, http://127.0.0.1:54324); no SMTP setup is needed. Before phase 9, decide how the remote project sends:
   - **(a) Mailgun sandbox:** no DNS. Only up to 5 authorized recipients get mail, so strangers can't confirm a sign-up.
   - **(b) A separate Mailgun sending subdomain** on a domain you control (e.g. `mg-sf.kozyr.info`): a DNS change (I4), and its own credentials (I3), not the original's.
   - **(c) Supabase's built-in mailer:** dev only (team members' addresses, a few per hour). Same limits as (a).

   The decision changes the remote `[auth.email.smtp]` in phase 9, and the order and contact mails in phase 5.
6. **Test accounts in `seed.sql` (carried over from phase 1).**
   - **Accounts, all at `example.com` with password `password123`:**
     - `admin@`, `editor@`, `customer-a@`, `customer-b@`
     - fixed ids `00000000-0000-4000-8000-0000000009xx`
   - **The seed is local-only and the repo is public:** never reuse these passwords anywhere.
   - **How:**
     - Insert into `auth.users`: `instance_id` `00000000-0000-0000-0000-000000000000`, `aud` and `role` `authenticated`, `encrypted_password` = `extensions.crypt('password123', extensions.gen_salt('bf'))`, `email_confirmed_at` = `now()`, `raw_app_meta_data` `{"provider":"email","providers":["email"]}`, `raw_user_meta_data` `{"name": …}`.
     - Set the token columns (`confirmation_token`, `recovery_token`, `email_change`, `email_change_token_new`) to `''`, not `null`: Auth fails to load a user whose token columns are `null`.
     - Insert a matching `auth.identities` row: `provider` `'email'`, `provider_id` = the user id, `identity_data` `{"sub": "<id>", "email": "<email>"}`.
     - `handle_new_user` creates the profiles. Then `update public.profiles set role = …` for the admin and the editor.
   - **Check:** sign in as each account through the API (step 8). Raw inserts into `auth` are the least documented part of this phase.
   - Phase 3's RLS tests use these accounts and their ids.
7. **pgTAP `supabase/tests/database/005_auth.test.sql`:**
   - **The hook:**
     - it returns `user_role` = the profile's role for an existing user, after a role change too
     - JSON `null` for an unknown `user_id`
     - every incoming claim is kept
   - **Privileges:**
     - `supabase_auth_admin` can execute the hook; `anon`, `authenticated` and `public` can't (`has_function_privilege`)
     - `anon` has no usage on `private`
   - **`has_role` / `is_staff`:** under `set local role authenticated` with `set_config('request.jwt.claims', '{"user_role":"editor"}', true)`, check editor, admin, customer and no claim (anon).
   - Then `supabase db lint --fail-on warning` and `npm run db:types` (CI checks both).
8. **Smoke test against the running Auth API: `scripts/auth-smoke.mjs`** (Node, `@supabase/supabase-js` as a root dev dependency, local URL and publishable key from `npx supabase status`). Steps:
   1. `signUp` with a random `…@example.com` address. Expect **no session**: confirmation is on.
   2. Fetch the confirmation email from Mailpit's API, take `token_hash` from the link, and `verifyOtp({ type: 'email', token_hash })`.
      - The routes are `GET /api/v1/search?query=to:<address>` and `GET /api/v1/message/<id>`; check them against Mailpit's API page.
      - This is exactly what phase 7's `/auth/confirm` will do.
   3. Decode the access token. Expect `user_role = "customer"` and `exp - iat = 900`.
   4. As the seeded admin (service key), promote the user to `editor`. Then `refreshSession()`: `user_role = "editor"`.
   5. `resetPasswordForEmail`, then the recovery link (`type: 'recovery'`), then `updateUser({ password })`. Expect a `password_changed` notice in Mailpit.
   6. `signInWithPassword` with the new password works, and the old one fails.
   7. `updateUser({ password })` without `current_password` in a normal session fails.
   8. Sign in as each seeded account.

   Clean up by deleting the user (admin API); the cascade removes its profile. The script isn't part of CI, because it needs the full stack.
9. **Update the plan:** tick phase 2, record the deviations (`require_current_password`, `otp_expiry` 1 h, Turnstile moved to phase 7) and the S15 decision.
10. **Done when:**
    - `db reset`, `db lint`, `db:test` (with `005_auth`) and the types check are green
    - `auth-smoke.mjs` passes end to end against the local stack
    - every email in Mailpit is in Ukrainian and links to `localhost:3000/auth/confirm`
    - the S15 mail option is chosen

- ✅ **Done (2026-11-30)**, implemented by Claude at the user's request:
  - **Migration `20261130110000_auth_roles.sql`:**
    - `private.custom_access_token_hook` (as step 1), executable by `supabase_auth_admin` only
    - `public.has_role(user_role)` and `public.is_staff()`
  - **`config.toml`:**
    - the step 3 settings
    - the hook (`pg-functions://postgres/private/custom_access_token_hook`)
    - six templates: `confirmation`, `recovery`, `email_change` and `magic_link`, plus the `password_changed` and `email_changed` notifications
  - **`supabase/templates/*.html`:** Ukrainian, Nest's wording and layout. Links go to `{{ .SiteURL }}/auth/confirm?token_hash=…&type=…&next=…`.
  - **`seed.sql`:** `admin@`, `editor@`, `customer-a@` and `customer-b@example.com`, password `password123`, ids `…000000000901`–`904`.
  - **Tests:**
    - pgTAP `005_auth.test.sql` (18 assertions; 84 in all, with and without the seed)
    - `npm run auth:smoke` (`scripts/auth-smoke.mjs`, 17 checks against the running stack and Mailpit)
  - **Tooling:**
    - root `.prettierrc` for `scripts/`, with `npm run format:check` in CI's `db` job
    - `@supabase/supabase-js` 2.119.0 (exact) as a root dev dependency, for the smoke script
  - **Deviations:**
    - `require_current_password` instead of `secure_password_change` (S8).
    - **`otp_expiry` 1 h** for every email link; the sign-up link was 48 h. "Send the link again" moved to phase 7.
    - **Turnstile moved to phase 7.**
    - **`has_role`/`is_staff` are `security invoker`,** not definer: they read only the JWT.
    - **S15:** the built-in mailer (see the S15 addendum).
  - **Found while testing:**
    - **Email-link sessions skip the current-password check:** a session from an email link (sign-up confirmation, recovery, magic link) may set a password without the current one (documented Auth behaviour). It's needed for reset, and acceptable: the link proves the user owns the inbox.
    - **Auth refuses `same_password`.**
    - **Template files are bind-mounted one by one into the local Kong container.** A tool that replaces the file instead of writing into it (`sed -i`, some editors' "safe write") leaves Kong serving nothing. Auth then **silently** sends its English default body with our Ukrainian subject. After editing templates, run `npm run db:stop && npm run db:start`. The smoke script checks every email uses our template.
    - Postgres can't `set role supabase_auth_admin` in tests, so pgTAP checks the hook's definer and owner, and the smoke script covers the real call from Auth.
  - **Carried over:**
    - **Phase 7:** `/auth/confirm` (accepts a relative `next` only), Turnstile, "send the link again", and messages for `email_address_not_authorized` and `over_email_send_rate_limit`.
    - **Phase 9:** apply the auth settings, hook and templates to the remote project. Check whether `supabase config push` covers them, or set them in the dashboard. No SMTP (S15).

### 3. RLS and its tests

**Checked (2026-12-01):**
- **The Supabase docs (Context7):**
  - the RLS guide and its performance recommendations
  - column-level security
  - Storage access control
- **The local database:**
  - the default grants and the `storage.buckets` columns
  - `set local role` inside a `pg_temp` helper, then `reset role`
  - that `supabase test db` also runs `supabase/tests/rls/`

**Concepts:**
- **Two layers, both needed:**
  - **GRANTs** decide *which operations and columns* a Postgres role may use at all.
  - **RLS policies** decide *which rows*.
  - A request needs both. A missing grant fails loudly (`42501 permission denied for table …`).
- **How a policy refuses depends on the operation:**
  - `select`, `update` and `delete` simply skip the rows it hides (0 rows, no error).
  - `insert`, and the `with check` of `update`, raise `42501 new row violates row-level security policy`.
  - Tests must assert the right one: an empty result, the row unchanged, or the error.
- **Postgres sees only two roles, `anon` and `authenticated`.** Every signed-in user is `authenticated`, whether customer, editor or admin. GRANTs can't tell them apart; only the policies can, through `user_role` in the JWT (`public.has_role`, `public.is_staff`). So a column grant like "admin may update `role`" is impossible. That's why roles change through an RPC (step 4).
- **Supabase's defaults are wide open:** `anon` and `authenticated` get **every** privilege on new `public` tables, including `TRUNCATE`, `REFERENCES` and `TRIGGER`. Execute on functions goes to `PUBLIC`. RLS is the only thing in the way, and `TRUNCATE` ignores RLS (PostgREST never sends it, but other clients could). Phase 3 narrows the grants to exactly what the matrix needs.
- **Policy style** (Supabase's recommendations):
  - Always say `to anon` / `to authenticated`.
  - Write `(select auth.uid())` and `(select public.is_staff())`, so they're evaluated once per statement.
  - Write one policy per table, operation and role: several permissive policies are OR-ed together, and the performance advisor flags them.
  - Separate `select` / `insert` / `update` / `delete` policies instead of `for all`.
- **Visibility that follows a parent:** a policy's subquery runs under RLS too. So `order_item` can say "visible if its order is visible": `exists (select 1 from public.customer_order o where o.id = order_id)`. It inherits every rule of `customer_order`, with nothing duplicated. The same goes for `page_section` → `page` and the link tables → `product` / `blog_post`.

1. **Migration `…_grants.sql`: the operations layer.**
   ```sql
   revoke all on all tables in schema public from anon, authenticated;
   -- New tables and functions start closed; each later migration grants explicitly.
   alter default privileges in schema public revoke all on tables from anon, authenticated;
   alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
   ```
   Then grant per table. `service_role` keeps everything, and it bypasses RLS.

   | Table | `anon` | `authenticated` |
   |---|---|---|
   | `site_settings` | select | select, update |
   | `menu`, `menu_item`, `product_category`, `product`, `product_to_category`, `blog_category`, `blog_post`, `blog_post_to_category`, `page`, `page_section`, `media` | select | select, insert, update, delete |
   | `profiles` | — | select, update (`name`, `phone`, `address`) |
   | `customer_order` | — | select, update (`status`) |
   | `order_item` | — | select |
   | `contact_submission` | — | select, update (`handled_at`), delete |

   - The new default privileges only affect objects created later by `postgres`, the role that runs our migrations.
   - `has_role` and `is_staff` already exist, so they keep their grants.
   - Phase 4's RPCs need explicit `grant execute` (S6 wants `place_order` for `service_role` only anyway).
2. **Migration `…_rls_content.sql`: the public content.** Each table gets a `select` policy plus staff `insert` / `update` / `delete` policies (`to authenticated`, `using` and `with check` = `(select public.is_staff())`).

   | Table | `select` policy (`to anon, authenticated`) |
   |---|---|
   | `site_settings`, `menu`, `menu_item`, `product_category`, `blog_category`, `media` | `true` |
   | `product` | `available or (select public.is_staff())` |
   | `page`, `blog_post` | `published_at <= now() or (select public.is_staff())`; `null` (a draft) compares to null, so it's hidden |
   | `page_section` | `exists (select 1 from public.page p where p.id = page_id)` |
   | `product_to_category` | `exists (select 1 from public.product p where p.id = product_id)` |
   | `blog_post_to_category` | `exists (select 1 from public.blog_post p where p.id = blog_post_id)` |

   - `site_settings` gets only an `update` policy for staff; its single row is created by migrations and seed.
   - Indexes already cover the `exists` lookups: primary keys and `IDX_page_section_page`.
3. **Migration `…_rls_orders_contact.sql`.**
   - `customer_order`:
     - `select`: `user_id = (select auth.uid()) or (select public.is_staff())`
     - `update`: staff (`using` and `with check`); the column grant limits it to `status`
     - no `insert` or `delete` policies: orders come from `place_order` (phase 4, as `service_role`)
   - `order_item`: `select` = its order is visible (the `exists` pattern).
   - `contact_submission`:
     - `select` and `update`: staff
     - `delete`: `(select public.has_role('admin'))`
     - no `insert`: `submit_contact` (phase 4)
4. **Migration `…_rls_profiles.sql`: own profile, staff reading, the role RPC.**
   - **Policies:**
     - `select`: `id = (select auth.uid()) or (select public.is_staff())`
     - `update`: `id = (select auth.uid())` in both `using` and `with check`, so only your own `name`, `phone` and `address` (column grants)
     - no `insert` (`handle_new_user`) and no `delete` (deleting the Auth user cascades)
   - **`public.set_user_role(p_user_id uuid, p_role public.user_role) returns public.profiles`:** `security definer`, `set search_path = ''`. It ports `AdminUsersService.update`:
     - **Not an admin:** `raise … using errcode = '42501'`.
     - **Your own account:** `OWN_ACCOUNT` ("Ask another admin to change your own account").
     - **Demoting the last active admin:** `LAST_ADMIN`. *(Built differently: see "Deviations" below.)*
       - "Active" means `banned_until is null or banned_until <= now()`.
       - First lock the admin rows with `select … from public.profiles where role = 'admin' order by id for update`, so two admins demoting each other can't both pass.
     - **Then update** and return the row. A role change applies at the user's next refresh (≤ 15 min, S9).
     - **Grants:** `revoke execute … from public, anon`; `grant execute … to authenticated` (the check is inside). The phase 8 admin calls it from a lifecycle callback instead of a plain `update`.
     - **Error shape:** use `errcode = 'P0001'`, `message` = the code (`OWN_ACCOUNT`, `LAST_ADMIN`) and `detail` = the English sentence. supabase-js then returns `error.code = 'P0001'` and `error.message = 'OWN_ACCOUNT'`, which the admin maps to a notification.
   - **Phase 8 note:** the `admin-users` Edge Function (block / unblock) must apply the same two rules.
5. **Migration `…_storage_media.sql`: the bucket (S10) and its policies.**
   - **The bucket**, created in the migration so `db push` creates it remotely too (instead of `[storage.buckets]` in `config.toml`, which is local only):
     ```sql
     insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
     values ('media', 'media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
     on conflict (id) do nothing;
     ```
   - **Policies on `storage.objects`:** staff `select`, `insert`, `update` and `delete`, each limited to `bucket_id = 'media' and (select public.is_staff())`.
     - Upload needs `insert`; `upsert` also needs `select` and `update`.
     - Everyone reads through the **public URL**, which skips policies, so `anon` needs no `select` policy. That also means nobody can *list* the bucket through the API.
   - Name the policies (e.g. `"media: staff upload"`): all buckets share the policies on `storage.objects`.
6. **Types:** `npm run db:types` (`set_user_role` appears in `Functions`).
7. **pgTAP tests in `supabase/tests/rls/`** (`supabase test db` runs subfolders too). Each file:
   - **Creates its own fixtures** inside its transaction, like phase 1's tests: users through `insert into auth.users` (profiles follow), then `update … set role` as `postgres`, with fixed ids. Tests don't depend on `seed.sql`, and CI starts the database without relying on it.
   - **Switches identity with helpers.** Copy them into each file; a `pg_temp` function lives only in its own session:
     ```sql
     create function pg_temp.as_user(p_id uuid, p_role text) returns void language plpgsql as $$
     begin
       perform set_config('request.jwt.claims',
         json_build_object('sub', p_id, 'role', 'authenticated', 'user_role', p_role)::text, true);
       set local role authenticated;
     end $$;
     create function pg_temp.as_anon() returns void language plpgsql as $$
     begin
       perform set_config('request.jwt.claims', '{"role": "anon"}', true);
       set local role anon;
     end $$;
     -- back to postgres: reset role;
     ```
   - **Files:**
     - **`010_grants.test.sql`:**
       - `table_privs_are('public', <table>, 'anon' | 'authenticated', array[…])` for every table
       - `column_privs_are` for the column grants
       - `policies_are('public', <table>, array[…])` for every table, so a stray extra policy fails
       - `function_privs_are` for `set_user_role`, `has_role` and `is_staff`
     - **`020_content.test.sql`:**
       - anon: reads published pages and posts and available products, but not drafts, scheduled rows or unavailable products
       - sections and links of a hidden page, post or product are hidden too
       - a customer can't insert, update or delete content (insert → `42501`; update and delete → 0 rows, row unchanged)
       - an editor can do all three
       - anon can't write at all (`42501 permission denied`)
     - **`030_profiles.test.sql`:**
       - a customer sees only their own profile and updates their own `name`
       - updating someone else's → 0 rows
       - updating their own `role`, `email` or `banned_until` → `42501` (column grant)
       - an editor reads all but updates none but their own
       - `set_user_role`: refused for customers and editors, `OWN_ACCOUNT`, `LAST_ADMIN` (one admin trying to demote themselves, and the only other admin), and allowed with two active admins
     - **`040_orders.test.sql`:**
       - customer A sees their own order and its items, never B's
       - anon sees none
       - an editor sees all and updates `status`
       - updating `subtotal` → `42501`
       - a customer's `status` update → 0 rows
       - nobody can insert or delete
     - **`050_contact.test.sql`:**
       - staff read and update `handled_at`
       - an editor's delete → 0 rows; an admin deletes
       - customers and anon see nothing and can't insert
     - **`060_storage.test.sql`:**
       - the bucket's settings
       - as an editor, `insert into storage.objects (bucket_id, name)` works; as a customer → `42501`
       - a customer's delete → 0 rows
8. **Through the real API: `scripts/rls-smoke.mjs`** (`npm run rls:smoke`, the plan's "Security" checks; local only, like `auth:smoke`). Using the publishable key and the seeded accounts:
   - **anon:**
     - `from('customer_order').select()` and `from('profiles').select()` are empty
     - a draft page (`delivery`) isn't returned
     - an unavailable product (`medivnyk`) isn't returned
   - **customer-a:**
     - `update({ role: 'admin' })` on their own profile → error
     - `rpc('set_user_role', …)` → error
     - `storage.from('media').upload(…)` → error
   - **editor:** an upload works, and the public URL serves it; delete it afterwards.
   - **admin:** `set_user_role` on customer-b works (then set it back).

   This catches what `set role` in pgTAP can't: PostgREST's own grants and schema cache, and the Storage API.
9. **Advisors:** after the first `db push` (phase 9), run the MCP `get_advisors` (security and performance). Locally, check whether Studio's Advisors page lists anything.
10. **Done when:**
    - every row and column of the access matrix has at least one allowing and one refusing test
    - `010_grants` pins every grant and policy
    - `rls:smoke` passes
    - `db lint` and the types check are green

- ✅ **Done (2026-12-01)**, implemented by Claude at the user's request:
  - **Migrations:**
    - `20261201100000_grants.sql`: everything revoked from `anon` and `authenticated`, then the per-table grants (step 1); new tables and functions start closed
    - `…100100_rls_content.sql`
    - `…100200_rls_orders_contact.sql`
    - `…100300_rls_profiles.sql` (policies and `set_user_role`)
    - `…100400_storage_media.sql` (the bucket and four `storage.objects` policies)
  - **pgTAP** `supabase/tests/rls/010`–`060`, **167 assertions** (251 in all):
    - grants, column grants, the exact policy list per table, and function privileges
    - for every role (anon, customer, no-claim user, editor, admin), what each may read and write
    - checked by deliberately weakening two policies: the tests caught both, including the inherited visibility of sections and order items
  - **`npm run rls:smoke`** (`scripts/rls-smoke.mjs`, 18 checks): the same rules through PostgREST and the Storage API, with the seeded accounts. It covers the public URL, the SVG and 10 MB limits, and the RPC error codes.
  - **Deviations:**
    - **`set_user_role` checks the caller's current role in `profiles` as well as the JWT.**
      - Nest trusted the access token, so a demoted or banned admin kept this power for up to 15 minutes.
      - With the check, the last-active-admin rule (`LAST_ADMIN`) holds by construction: the caller is an active admin and never the target. The function doesn't need that check any more.
      - Two admins demoting each other at once: the admin rows are locked in id order first, so the second one waits, then gets `FORBIDDEN`.
      - Errors: `FORBIDDEN` (42501), `OWN_ACCOUNT` (P0001), `NOT_FOUND` (P0002); the sentence is in `details`.
    - **`site_settings`:** staff may also `insert` the one row (for an empty remote database); still no `delete`.
    - **The admin can't edit other people's name, phone or address,** as in Nest (`AdminUsersService`: "personal fields stay the owner's").
  - **Found while building:**
    - **The global default "PUBLIC may execute every function"** can't be revoked per schema. `alter default privileges … in schema public` only removes Supabase's `anon`/`authenticated` defaults, so a global `alter default privileges revoke execute on functions from public` was added.
      - It also closes `pg_temp` functions in tests: test helpers now `grant execute` to `anon, authenticated` (fixed in `005_auth` too).
      - **From now on, every new function needs an explicit `grant execute`, including the trigger and RPC functions of phase 4.** Trigger functions don't: triggers don't check execute when they fire.
    - **Storage refuses plain `DELETE`s** on `storage.objects` (trigger `protect_objects_delete`) unless `storage.allow_delete_query` is on, as the Storage API sets it. The storage test sets it to reach the policies.
    - **The local stack's email templates went stale again** after the files were rewritten outside the stack; `db:stop` + `db:start` fixed them (see phase 2).
  - **Carried over:**
    - **Phase 4:** explicit `grant execute` on each new function. `place_order` and `submit_contact` go to `service_role` only.
    - **Phase 8:** the users screen calls `set_user_role` and maps `FORBIDDEN` / `OWN_ACCOUNT`; the `admin-users` Edge Function applies the same checks (fresh admin check, not your own account, never the last active admin) to bans.
    - **Phase 9:** the advisors (MCP `get_advisors`) after the first `db push`.

### 4. Business logic in SQL

**Checked (2026-12-01):**
- **The Supabase docs (Context7):** database functions, security definer vs invoker, function privileges.
- **The Nest sources being ported:**
  - `orders/services/pricing.ts` and `orders.service.ts`
  - `orders/dto/create-order.dto.ts`
  - `orders/entities/order-status.ts`
  - `orders/services/admin-orders.service.ts`
  - `content/mappers/page.mappers.ts` and `content/services/section-references.service.ts`
  - `content/services/ordering.ts` and `admin-menus.service.ts`
  - `catalog/mappers/catalog.mappers.ts`
  - `contact/dto/create-contact.dto.ts` and the throttle settings
- **The local database:** collation `en_US.UTF-8`, used for "by title" orders.

**Rules for every function in this phase:**
- **No `security definer` in `public`.** The docs: "A security definer function in an exposed schema is callable over the Data API with the creator's privileges. Never create one in a schema listed under Exposed schemas." Every function below runs as **`security invoker`**:
  - the site's and admin's calls are filtered by RLS
  - the server-only ones (`place_order`, `submit_contact`, `hit_rate_limit`) are executable by `service_role` alone, which has every grant and bypasses RLS anyway
- **Explicit grants.** Since phase 3, new functions start closed. Each migration ends with `grant execute on function … to <exactly the roles that need it>`, and `010_grants` pins it. Trigger functions need no grant: a trigger fires without the caller's execute right (checked 2026-12-01).
- **`set search_path = ''`** and schema-qualified names, as in phases 1–3. `stable` for read-only functions.
- **One error convention** (as phase 3's `set_user_role`): `raise exception '<CODE>' using errcode = …, detail = …`.
  - supabase-js returns `error.message = '<CODE>'`, `error.code` = the SQLSTATE and `error.details` = the detail.
  - The site's route handlers and the admin map the code (S7).
  - When a detail carries data (the unavailable lines), it's JSON text.

0. **Fix-up from phase 3: `set_user_role` is a definer in `public`.** It checks its caller and is tested, but it's exactly what the docs forbid. Move the body into `private.set_user_role` (definer, unchanged). Keep `public.set_user_role` as a one-line **invoker** wrapper (same signature, so the admin and the types don't change).
   - **New grants:** `grant usage on schema private to authenticated` and `grant execute on function private.set_user_role(…) to authenticated`. PostgREST serves only `public`, so this exposes nothing over HTTP.
   - **Close the older `private` functions first.** The phase 1 and 2 functions predate the closed defaults and still have `PUBLIC` execute. Run `revoke execute on all functions in schema private from public`. Triggers keep working (checked), and the hook keeps its `supabase_auth_admin` grant.
   - **Tests:** update `005_auth` (authenticated now has usage on `private`, and executes only `private.set_user_role` there) and `010_grants`.
1. **`public.get_page(p_slug text) returns jsonb`.** `language sql`, `stable`, invoker, executable by `anon` and `authenticated`. A port of `PagesService.findBySlug` + `page.mappers.ts`.
   - **Explicit filters, not just RLS:** `published_at <= now()` for the page and `available` for products, even for staff.
     - The site's server components call it with the visitor's cookies.
     - Relying on RLS alone, an editor browsing the site would get drafts, and Next could cache them for everyone.
     - Same result for every caller = cache-safe. A draft preview can come later as its own function.
   - **Unknown, draft or scheduled slug:** the result is `null` (the site's 404, as Nest: never reveal unpublished slugs).
   - **One statement, no helper functions,** built as CTEs, each kind of reference loaded once whatever the number of sections (as `SectionReferencesService`):
     1. `pg`: the page
     2. `sections`: its sections, `order by position, id`
     3. `media_ids`: every media id the sections name. Use `jsonb_path_query(data, …)` over the paths `$.imageId`, `$.iconId`, `$.placeholderImageId`, `$.imageIds[*]` and `$.items[*].iconId`, plus `pg.seo_share_image_id`.
     4. `media_json`: `id → {id, path, alt, width, height}` for those ids. `path`, not `url`: the site builds the public URL (S10, phase 5).
     5. `products_json`: `id → ProductDto`, for the products any section can show:
        - the `selected` ids
        - the `category` sources' categories
        - the featured ones, if any section is `featured`
        - the favorite ones, if any section is `favorite`

        Each `ProductDto` has `{id, slug, title, description, price, weight, calories, available, featured, favorite, image, categories}`. Its `categories` are ordered by `position, name`, each `{id, name, slug}`.
     6. `blog_categories`: `{id, name, slug}` for the `news` sections.
     7. The result: `{id, slug, title, seo: {title, description, shareImage}, sections: [...]}`, each section `{id, type, title, ...}` built with `case type when 'image-banner' then … end`.
   - **Per type,** exactly the fields of the site's DTOs (`frontend/src/shared/api/schema.ts`: `ImageBannerSectionDto`, …), camelCase, so phase 7's mapper stays thin:
     - **`products`:**
       - `featured` and `favorite`: available products by `title, id`
       - `category`: the category's available products by `title, id`
       - `selected`: the editor's order, via `jsonb_array_elements_text(...) with ordinality`, dropping missing and unavailable products
       - `layout` defaults to `slider`
     - **Missing references:** a missing single reference becomes `null`; a missing list entry is left out.
     - **Defaults when a key is missing:** `news.layout` `slider`, `contact.showForm` `false`, `promo.invertLayout` `false`, and every optional field `null`.
   - **The order of rows inside `jsonb_agg`** needs `jsonb_agg(x order by …)`; without it the order is unspecified.
2. **`public.place_order(…) returns jsonb`.** A port of `priceOrder` + `OrdersService.create`; invoker; **`service_role` only** (S6).
   - **Typed parameters, not one jsonb blob,** so the generated types check the route handler's call:
     - `p_user_id uuid` (`null` = guest; the handler takes it from `getClaims()`, never from the body)
     - `p_items jsonb` (`[{productId, quantity}]`)
     - `p_name text`, `p_email text`, `p_phone text`
     - `p_shipping_method public.shipping_method`
     - `p_address text` and `p_comments text`
   - **Steps:**
     1. **Validate the lines:**
        - a JSON array of 1–50 elements
        - each `productId` a uuid (compare lowercased) and `quantity` an integer 1–99
        - no product twice

        Otherwise `INVALID_ITEMS` (22023), with the reason in the detail. The handler's yup check comes first; this is the last line.
     2. **A signed-in buyer** must have a profile and not be banned; otherwise `ACCOUNT_INACTIVE` (Nest: 401 "never a silent guest order").
     3. **Price from the database:** `jsonb_array_elements(p_items) with ordinality` left-joined to `product`.
        - If any line's product is missing or unavailable, raise `PRODUCTS_UNAVAILABLE` (errcode `P0001`).
        - Its `detail` is the JSON `[{"field": "items.<i>.productId", "messages": ["product is not available"]}]`, with **every** bad line and a 0-based `i`, as Nest. The handler maps it to 409 with these `details` (S7).
     4. **Insert:**
        - the order: trimmed strings; `address` `null` for pickup; empty `comments` → `null`; status `new`; `subtotal` = Σ line totals
        - its items: `position` = the line index, `title` and `unit_price` copied, `line_total` = price × quantity
        - one function call = one transaction, so the order and its items are stored together or not at all
     5. **Return the order as `OrderDto`:** `{id, number, status, shippingMethod, name, email, phone, address, comments, subtotal, createdAt, items: [{productId, title, unitPrice, quantity, lineTotal}]}`. The handler builds both emails from it.
   - **Grants:** `revoke … from public, anon, authenticated` is already the default, so `grant execute … to service_role` only.
3. **Status transitions: `private.check_order_status()` + trigger `check_status`** on `customer_order`: `before update of status … for each row when (old.status is distinct from new.status)`.
   - **`ORDER_TRANSITIONS`:**
     - `new` → `processing` or `declined`
     - `processing` → `completed` or `declined`
     - `declined` and `completed` are final
   - **Anything else** is `INVALID_TRANSITION` (`check_violation`, detail `An order can't go from "x" to "y"`). This applies to `service_role` too.
   - **Concurrency, corrected from the old text:**
     - The row lock makes the second of two concurrent updates see the first one's status as `OLD`.
     - **But the second update still succeeds if its move is valid from the new status.** Example: A moves `new → processing` while B moves `new → declined`; B then goes `processing → declined`, which is valid.
     - Nest refused that with 409 `ORDER_STATUS_CHANGED` (a conditional update on the status it had read).
     - **Phase 8 keeps that:** the admin updates with `.update({ status }).eq('id', id).eq('status', previousStatus)`; 0 rows → "the order changed, reload". Note it in phase 8.
4. **`public.submit_contact(p_name text, p_email text, p_message text) returns jsonb`.** Invoker, **`service_role` only**.
   - Trims, inserts, and returns `{id, createdAt}`.
   - The table's checks (non-empty name, the email pattern, the 1–5000 length) refuse bad input with `23514`; the handler validates first anyway.
5. **Rate limits (S16):**
   - **The table `private.rate_limit`:** `key text primary key` (a SHA-256 hex of the real key, so no IPs or emails are stored), `window_start timestamptz`, `hits integer`.
   - **`public.hit_rate_limit(p_key text, p_max integer, p_window interval) returns boolean`:** invoker, `service_role` only, true = allowed.
     - **One statement, a fixed window:**
       ```sql
       insert into private.rate_limit as r (key, window_start, hits)
       values (encode(extensions.digest(p_key, 'sha256'), 'hex'), now(), 1)
       on conflict (key) do update
         set hits = case when r.window_start + p_window <= now() then 1 else r.hits + 1 end,
             window_start = case when r.window_start + p_window <= now() then now() else r.window_start end
       returning hits <= p_max;
       ```
     - **Access:** `grant usage on schema private to service_role` and `grant select, insert, update, delete on private.rate_limit to service_role`. `service_role` bypasses RLS, but not missing grants.
     - **Housekeeping:** delete rows whose window ended over a day ago, either in the same function (cheap with few rows) or from the keep-alive route (phase 7).
   - **Keys and numbers** (the handlers' job, phase 7):
     - `order:user:<id>` (signed in) or `order:ip:<ip>` (guest): 10 per hour
     - `contact:<ip>:<lowercased email>`: 5 per hour
     - as Nest: a request counts even if it then fails
   - **`extensions.digest`:** `pgcrypto` is installed in `extensions` locally (checked 2026-12-01). The built-in `sha256(convert_to(p_key, 'UTF8'))` works too, with no extension.
6. **Reordering (D9):** a port of `applyOrder`. Invoker; executable by `authenticated`.
   - **Functions:**
     - `reorder_page_sections(p_page_id uuid, p_ids uuid[])`
     - `reorder_menu_items(p_menu_id uuid, p_group public.menu_item_group, p_ids uuid[])` (scope = a menu's group, as Nest)
     - `reorder_product_categories(p_ids uuid[])` (all categories)
   - **Each one:**
     1. `if not public.is_staff()` → `FORBIDDEN` (`42501`). RLS would also stop the update, but silently.
     2. Lock the scope's rows: `select … where <scope> order by id for update` (a fixed order, so two reorders can't deadlock).
     3. If `p_ids` isn't exactly that set (same size, no duplicates, no strangers), raise `ORDER_MISMATCH` (`P0001`, "The list has changed; reload it and try again").
     4. One update:
        ```sql
        update public.page_section s set position = o.pos - 1
        from unnest(p_ids) with ordinality as o(id, pos)
        where s.id = o.id;
        ```
   - Return `void`; the admin refetches the list.
7. **Categories for the admin** (`admin-products.service.ts` / `admin-blog-posts.service.ts`):
   - **`set_product_categories(p_product_id uuid, p_category_ids uuid[])` and `set_blog_post_categories(p_post_id uuid, p_category_ids uuid[])`:** invoker, `authenticated`, staff check first.
     - Delete the links not in the list, insert the missing ones (`on conflict do nothing`); an empty array clears them.
     - An unknown category id fails on the foreign key (`23503`); map it to "category not found" in the admin.
   - **Read views `admin_product` and `admin_blog_post`:** `with (security_invoker = on)`, so the base tables' RLS applies to the caller. Each is `select p.*, coalesce(array_agg(...), '{}') as category_ids` from one table plus a correlated subquery.
     - Grant `select` to `authenticated`: views start closed like tables, and the staff-only rows come from RLS.
     - The admin lists and edits through these.
     - **Phase 8 to verify:** a simple view stays auto-updatable for its plain columns (`category_ids` is read-only), so `update` through `admin_product` may work directly. Otherwise the lifecycle callback updates `product`.
8. ~~**Optional: `audit_log`.**~~ **Moved to phase 8, step 8** (user, 2026-12-01).
9. **Types:** `npm run db:types`. The new RPCs and the two views appear; check the arguments read well in TypeScript (e.g. `p_items: Json`).
10. **pgTAP `supabase/tests/logic/`:**
    - **`010_grants` (`tests/rls`):**
      - `function_privs_are` for every new function: `get_page` for anon and authenticated; `place_order`, `submit_contact` and `hit_rate_limit` for none of them; reorder and categories for authenticated only
      - `table_privs_are` for the two views
    - **`070_get_page.test.sql`:**
      - every one of the 10 section types, with its fields and defaults
      - a deleted media item → `null`; a deleted product in `selected` → left out, the order kept
      - unavailable products left out of every source
      - the `category`, `featured` and `favorite` orders by title
      - a draft, a scheduled and an unknown slug → `null`, also for an editor
      - the SEO share image
      - sections in `position, id` order
    - **`080_place_order.test.sql`:**
      - prices and totals from the database, even if the lines carry a `price`
      - one bad line and two bad lines → `PRODUCTS_UNAVAILABLE` with the right `items.<i>.productId`, and nothing inserted
      - 0 and 51 lines, quantity 0 and 100, and a duplicate product → `INVALID_ITEMS`
      - a banned user → `ACCOUNT_INACTIVE`
      - a guest order has `user_id` `null`
      - a pickup order with an address stores `null`
      - anon and authenticated can't execute it
    - **`090_order_status.test.sql`:** every allowed move (4) and refused move (12 = the other pairs) from each status, `service_role` included.
    - **`100_contact_rate_limit.test.sql`:**
      - `submit_contact` stores trimmed values
      - `hit_rate_limit`: allowed up to `max`, refused after, allowed again in a new window (move `window_start` back to test)
      - the table stores a hash, not the key
    - **`110_reorder_categories.test.sql`:**
      - a reorder sets positions 0…n-1
      - a missing, extra or foreign id → `ORDER_MISMATCH`, positions unchanged
      - a customer → `FORBIDDEN`
      - `set_*_categories` replaces the set and clears it with `{}`
      - the views show `category_ids` to staff and nothing to a customer
11. **Done when:**
    - all the tests above pass, along with `db lint`, the types check and both smoke scripts
    - `select public.get_page('home')` returns the seeded home page with resolved products and media
    - the plan's phase 7 and 8 notes are updated: the route-handler error mapping, `.eq('status', previous)`, the views

- ✅ **Done (2026-12-01)**, implemented by Claude at the user's request:
  - **Migrations `20261201110000`–`110400`:**
    - `set_user_role_private`: step 0
    - `get_page`
    - `orders_logic`: `place_order` and the status trigger
    - `contact_rate_limit`: `submit_contact`, `private.rate_limit` and `hit_rate_limit`
    - `admin_helpers`: three reorder functions, two category setters, two views
  - **pgTAP:**
    - `supabase/tests/logic/070`–`110`: **111 assertions**
    - `010_grants` extended to 94: every new function's execute rights, "no `security definer` in `public`", "only `has_role` and `is_staff` executable by `PUBLIC`", and the views
    - `005_auth` updated for step 0
    - **391 in all,** passing with and without the seed
    - checked by deliberately breaking three rules (the `available` filter in `get_page`, the unavailable-line check in `place_order`, the status trigger): the tests caught each
  - **`npm run logic:smoke`** (`scripts/logic-smoke.mjs`, 10 checks): the same functions through PostgREST, including the error shape the site and admin map.
    - `error.message` is the code.
    - `error.details` is the sentence, or the JSON list of bad lines for `PRODUCTS_UNAVAILABLE`.
    - `error.code` is the SQLSTATE.
  - **Deviations:**
    - **`place_order`'s parameters:** `p_user_id` is the **last** parameter, `default null`. The generated types then make it optional (`p_user_id?: string`); as a first, required parameter it was a `string` that couldn't be `null` for guests.
    - **A line with any key besides `productId` and `quantity`** (e.g. a client `price`) is refused with `INVALID_ITEMS`, as Nest's `forbidNonWhitelisted`, not silently ignored.
    - **`ORDER_TOO_LARGE`** (22003) is new. The money columns are `integer`, and the largest allowed price × 99 overflows them; the total is computed as `bigint` and refused cleanly.
    - **Status transitions:** the plan's "4 allowed, 12 refused" is 4 allowed and **8** refused: 12 pairs of different statuses in all.
    - **The admin views** filter `where is_staff()` as well, so customers get no rows (the data is public anyway).
    - **`hit_rate_limit`** deletes counters older than 2 days on each call, never the current key's row (one statement can't both delete and update a row). Windows must be at most a day.
  - **Found while building:**
    - **The explicit `available` filter in `get_page` matters only for staff.** For anon, RLS already hides unavailable products; the "editor gets exactly what anon gets" test is the one that guards it.
    - **`products` with source `featured` or `favorite`** show the seeded products too, so tests filter to their own fixtures (`gp-…`).
  - **Carried over:**
    - **Phase 7:** the route handlers' error mapping and rate-limit keys (phase 7, step 9).
    - **Phase 8:** the RPCs and views for the resources (step 2 below).
    - **Step 8 (`audit_log`)** moved to phase 8 (user, 2026-12-01).

### 5. Media and emails

**Scope:** phase 5 builds and tests the **building blocks**; phase 7 wires them in.
- **Media:** the Storage URL helper and the `next/image` configuration.
- **Emails:** the mail module and its templates.

The site's data layer still calls the Nest API until phase 7, and the types (`Media`, `OrderDto`) still come from Nest's OpenAPI file. So the new helpers sit **next to** the old ones, and the call sites switch in phase 7. Changing `Media` now would break the build in many places for no gain.

**Checked (2026-12-01):**
- **Next 16 docs (Context7):**
  - `images.remotePatterns`
  - the new **local IP restriction:** Next 16 refuses to optimize images from local IPs unless `images.dangerouslyAllowLocalIP: true`, and the local Supabase is `127.0.0.1`
  - `images.qualities`
- **Vercel docs:**
  - **Hobby image allowance:** **5,000 transformations per month**, counted on every cache miss and stale hit; over the limit, new transformations fail
  - **Outbound mail:** SMTP works from functions except on port 25 (587 and 465 are open); Vercel recommends sending inside `after()`, which phase 7 does
- **Email services, free and without your own domain:**
  - Mailgun's sandbox domain delivers only to up to **5 confirmed addresses** (about 100 per day)
  - Resend's `onboarding@resend.dev` delivers only to **your own account's address** (100 per day, 3,000 per month)
  - so neither can mail arbitrary customers without a verified domain
- **The Nest sources being ported:**
  - `api/src/mail/` (`templates/format.ts`, `services/smtp-transport.ts`, `types/mail.types.ts`)
  - `orders/templates/order-emails.ts`: `orderShopNotification` and `orderConfirmation`
  - `contact/templates/contact-emails.ts`: `contactNotification`
- **The site:**
  - `shared/utils/helpers/media.ts`
  - `shared/ui/base/MediaImage` (the one `next/image` wrapper; it takes a `format`)
  - `prefixContentImages`, called in 5 places
  - `PageSEO`
  - `next.config.ts`

**Sources:**
- [Vercel image limits](https://vercel.com/docs/image-optimization/limits-and-pricing)
- [Vercel and SMTP](https://vercel.com/kb/guide/serverless-functions-and-smtp)
- [Mailgun authorized recipients](https://help.mailgun.com/hc/en-us/articles/217531258)
- [Resend test domain](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain.md)
- [Resend limits](https://resend.com/docs/knowledge-base/resend-sending-limits)

0. **Decision (S15 addendum): what the live site sends.** Locally, every email goes to Mailpit, so the code and tests are the same either way. Only the production settings differ.

   | Option | Shop notifications (new order, contact message) | Customer's order confirmation | Setup |
   |---|---|---|---|
   | **(a) Shop-only, free provider** (recommended) | yes, to your own address | not sent (the checkout success page shows the order) | a Mailgun sandbox or a Resend account; SMTP credentials as Vercel env vars |
   | (b) No emails in production | no (the admin dashboard shows new orders and messages, phase 8) | no | none |
   | (c) A verified sending domain | yes | yes | a DNS change (I4) and its own credentials (I3) |

   - **Why (a):** the shop still hears about orders by email, and nothing needs DNS; customers wouldn't get mail under (a) or (b) anyway.
   - **Which provider:** Resend is the simplest, since its free test sender mails your account's address without any setup. With Mailgun's sandbox you first add and confirm the recipient.
   - **Switching later** (to (c)) is a settings change: `MAIL_CUSTOMER_COPIES=true` plus the new SMTP credentials.
1. **Site settings for Supabase:** `frontend/.env.example`, plus `.env.local` from `npx supabase status`.
   - `NEXT_PUBLIC_SUPABASE_URL` (local `http://127.0.0.1:54321`)
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (used from phase 7; added now so the env is complete)

   **Keep** `API_URL`, `NEXT_PUBLIC_API_URL` and `output: "standalone"` for now: the Nest data layer still uses them.
   - `API_URL` goes in phase 7, with `shared/api/client.ts`.
   - `standalone` goes in phase 9: Vercel builds without it.
2. **`next.config.ts` images:**
   - **`remotePatterns`:** add the Storage public path, built from the env: `new URL(\`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/**\`)`. Next accepts `URL` objects there. Keep the Nest patterns until phase 7.
   - **`dangerouslyAllowLocalIP`:** `true` **only when** `NEXT_PUBLIC_SUPABASE_URL` is a local address (`127.0.0.1` or `localhost`), computed in the config with a comment on the SSRF risk. Production is always `false`. `next dev` keeps `unoptimized: isDev`, so this matters for a local `next build && next start`.
   - **Saving the 5,000 transformations a month:**
     - Leave `formats` at the default (`image/webp` only): AVIF would double the count.
     - Leave `qualities` at the default `[75]`.
     - Set `minimumCacheTTL` to 30 days. Storage paths never change (step 4), so a cached size never goes stale.
     - Keep `deviceSizes` and `imageSizes` at their defaults, unless the page sizes show many unused widths.
3. **Storage helpers:** new functions in `shared/utils/helpers/media.ts` next to the old ones, with Jest tests.
   - **`type StorageMedia = { id: string; path: string; alt: string | null; width: number | null; height: number | null }`:** what `get_page` and the tables return (phase 4).
   - **`storageUrl(path)`:**
     - returns `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/` + the path, each segment `encodeURIComponent`-ed and `/` kept
     - one function for the server and the browser (same `src`, no hydration mismatch)
   - **`storageImageProps(media)`:** `{ src, width, height, alt }`, with the same 1200×800 fallback as today. There's no `format` argument: Storage has no size variants (transforms are Pro-only, S10), and `next/image` makes the sizes from the `sizes` prop.
   - **Tests:**
     - a nested path
     - spaces and Cyrillic in a name
     - no double slash with a trailing `/` in the env
     - the fallback size
     - an empty `alt` for a decorative image
   - **Notes for phase 7:**
     - `MediaImage` drops its `format` prop for `sizes` (check each caller's layout)
     - `PageSEO` uses `storageUrl`
     - the old helpers and `prefixContentImages` are deleted: the import (phase 6) rewrites `src="/uploads/…"` to full Storage URLs, so HTML needs no rewriting at render
4. **Storage conventions** (for the import in phase 6 and the admin upload in phase 8; nothing to build now):
   - **Path:** `<media.id>.<ext>` (e.g. `0b9f…c2.webp`), never reused. A new file is a new row and a new path, so URLs can be cached for a long time. `media.folder` stays an admin-side grouping, not part of the path.
   - **Upload options:** `{ contentType, cacheControl: '31536000', upsert: false }`. supabase-js sets `cacheControl` to 3600 s if not told otherwise.
   - **Deleting:** remove the object, then the row (phase 8). Imported HTML that points at a deleted file shows a broken image, as in Nest today.
5. **Mail, split by FSD layer** (server-only: `import "server-only"` at the top of each entry point), ported from Nest. Not a `features/Mail` slice: features can't import each other, and the order and contact features are what send mail. Generic sending goes in `shared`; each email lives with the feature that sends it.
   - **`shared/lib/mail/types.ts`:** `MailMessage` `{ to, replyTo?, subject, text, html }` and `MailContent`, as Nest.
   - **`shared/lib/mail/format.ts`:** `escapeHtml`, `formatMoney` (kopiykas → `189,00 ₴`) and `layout`.
   - **`entities/Order/model/types.ts`:** `PlacedOrder`, the type of what `place_order` returns (Nest's `OrderDto` shape: `id`, `number`, `status`, `shippingMethod`, …, `items[]`).
   - **`features/Order/placeOrder/server/orderEmails.ts`:** `orderShopNotification(order, { registered })` and `orderConfirmation(order)`, exported from the slice's `index.server.ts`.
   - **`features/Form/sendContactForm/server/contactEmail.ts`:** `contactNotification(message)`, exported from `index.server.ts`.
   - **`index.server.ts`** (FSD's Next.js convention): the slice's server-only public API. `index.ts` is imported by Client Components, so `server-only` code never goes there.
   - **`shared/lib/mail/send.ts`:**
     - **The transport:** a nodemailer SMTP transport from the env, the same code path for Mailpit locally and the provider in production (Vercel allows port 587).
     - **`sendMail(message)`:** never throws. On failure it logs **only** the message kind and the error code (no addresses, subjects or bodies, as Nest).
     - **When there's nothing to send to:** if `MAIL_ENABLED` isn't `true`, it does nothing (option (b), and tests). `sendCustomerMail` sends only when `MAIL_CUSTOMER_COPIES=true` (option (a) leaves it `false` in production).
   - **Env** (server only, never `NEXT_PUBLIC_`):
     - `MAIL_ENABLED`
     - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`
     - `MAIL_FROM`, `MAIL_NOTIFY_TO`
     - `MAIL_CUSTOMER_COPIES`

     Read them once in `shared/lib/mail/config.ts`, with a clear error naming the missing variable when `MAIL_ENABLED=true`.
   - **Dependencies:** `nodemailer` and `@types/nodemailer`. Check the current versions with `npm view` and pin versions released at least two weeks ago.
   - **Tests (Jest):**
     - port `format.spec.ts`, `order-emails.spec.ts` and `contact-emails.spec.ts`: escaping user input, the money format, the subjects (fixed text and the number only), the shop notification's `replyTo`
     - `send.ts` with a fake transport: disabled, customer copies off, a failure logged without personal data
6. **Local mail through Mailpit:**
   - Expose its SMTP port in `supabase/config.toml` (`[local_smtp] smtp_port = 54325`), then `npm run db:stop && npm run db:start`.
   - In `.env.local`: `MAIL_ENABLED=true`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=54325`, `SMTP_SECURE=false`, `MAIL_FROM="SimpleFood <shop@example.com>"`, `MAIL_NOTIFY_TO=shop@example.com`, `MAIL_CUSTOMER_COPIES=true`.
   - Add one Jest test that runs only when `MAILPIT_URL` is set (skipped in CI). It sends the three emails through the real transport and reads them back from Mailpit's API (`/api/v1/search`, as `auth-smoke.mjs` does): subjects, recipients, `Reply-To`, Ukrainian text, HTML escaping.
7. **Production settings (option (a)), recorded for phase 9:** Vercel env vars with the provider's SMTP credentials. Port 587 with `SMTP_SECURE=false`, or 465 with `true`. `MAIL_NOTIFY_TO` = your own address; `MAIL_CUSTOMER_COPIES=false`. New credentials only (I3).
8. **Done when:**
   - Jest is green for the Storage helpers, the templates and `send.ts`
   - the Mailpit test passes locally: all three emails arrive with the right subjects, recipients and `Reply-To`
   - `next.config.ts` accepts the Storage URL (a quick `next build` needs the Nest API for its pages, so the visual check is phase 7's browser run)
   - the frontend's lint, typecheck and tests pass in CI
   - the S15 option is recorded in this plan

- ✅ **Done (2026-12-01)**, implemented by Claude at the user's request. **S15: option (a) with Resend** (user).
  - **Mail**, split by FSD layer (moved there from a first `src/server/mail/`, at the user's request):
    - `shared/lib/mail/` (generic, knows nothing about orders or contacts):
      - `types.ts`: `MailMessage`, `MailContent`, `MailTransport`
      - `config.ts`: `readMailConfig()`, which names a missing variable
      - `format.ts`: `escapeHtml`, `formatMoney`, `layout`, ported unchanged
      - `transport.ts`: nodemailer SMTP with short timeouts and no debug output
      - `send.ts`: `createMailer()` → `notifyShop` / `mailCustomer`
      - `index.ts`: `import "server-only"`, the env-built `mailer()`, `MailContent` and the format helpers
    - `entities/Order`: `PlacedOrder` and `PlacedOrderItem` (what `place_order` returns)
    - `features/Order/placeOrder`: `server/orderEmails.ts`, exported from `index.server.ts`
    - `features/Form/sendContactForm`: `server/contactEmail.ts` (takes the slice's `ContactUsFormValues`), exported from `index.server.ts`
  - **Dependencies:** `nodemailer` 10.6.0 (ships its own types) and `server-only` 0.0.1, both pinned; Jest maps `server-only` to an empty stub (`jest.server-only.js`).
  - **Storage helpers** in `shared/utils/helpers/media.ts`: `StorageMedia`, `storageUrl(path)` and `storageImageProps(media)`, next to the Nest ones until phase 7.
  - **`next.config.ts`:**
    - the Storage `media` pattern, built from `NEXT_PUBLIC_SUPABASE_URL`
    - `dangerouslyAllowLocalIP` only when that URL is local
    - `minimumCacheTTL` 31 days (the installed docs' example; Next 16's default is 4 hours)
    - the default `formats` (WebP) and `qualities` (`[75]`) kept on purpose
  - **Local and env setup:**
    - `supabase/config.toml`: `[local_smtp] smtp_port = 54325`
    - `frontend/.env.example`: the Supabase and mail variables, each explained, including Resend's production values
  - **Tests** (Jest, 112 in all, all passing):
    - the three ported template specs
    - `config` (6) and `send` (9)
    - the Storage helpers (5 new)
    - `shared/lib/mail/mailpit.test.ts` (runs only with `MAILPIT_URL`, skipped in CI): **passed locally**. At first it sent the three emails (3 tests); since the FSD move, `shared` can't import the features' templates, so it sends plain messages (2 tests: sender, recipients, `Reply-To`, Ukrainian text, the layout). The templates' escaping and text are covered by their unit tests.
  - **Checked end to end** (a local production build against the local stack):
    - a PNG uploaded to `media` (with `cacheControl: 31536000`) is served by `/_next/image` as WebP, cached a year (`MISS`, then `HIT`)
    - another bucket's URL and an unlisted quality (`q=90`) are refused with 400
    - the test image and the build output were removed afterwards
  - **Deviations:**
    - **Sending returns a promise instead of queuing in the background** (Nest's `MailService`). On Vercel a function stops after its response, so phase 7's handlers `await` it inside `after()`. It keeps Nest's retries (after 1 s and 5 s, none on a permanent 5xx) and logs only codes, never addresses, subjects or bodies.
    - **STARTTLS is required only when logging in** without implicit TLS (provider SMTP on 587). Local Mailpit has neither.
    - **The visual check happened in phase 5:** the production build turned out to need no Nest API (its pages render on demand), so the image check above replaces "phase 7's browser run" for images.
  - **Found while building:**
    - **`npm audit`** lists 7 existing advisories in the site's dependencies, none from this phase. The serious one is in `next` 16.2.0 itself (critical: denial of service with Server Components). **Doing phase 7 step 1 (upgrade Next) early is recommended**, before any deploy. Done on 2026-12-01 (16.4.6; see phase 7 step 1).
    - **Next 16 warns that it inferred the workspace root:** there are two lockfiles (root and `frontend/`). It's harmless locally. In phase 9, set the Vercel project's root directory to `frontend/`, or set `outputFileTracingRoot` / `turbopack.root`.
    - **The old `frontend/.next`** (the VPS build carried over from phase 0) is gone, replaced and then removed by the build check.
  - **Carried over:**
    - **Phase 7:**
      - `MediaImage` and `PageSEO` switch to the Storage helpers
      - `MediaImage`'s `format` prop becomes `sizes`
      - `prefixContentImages` and the Nest helpers are deleted
      - the route handlers call `mailer()` (`@/shared/lib/mail`) inside `after()`, with the emails from the features' `index.server.ts`
    - **Phase 9:** the Resend account, API key and env vars

### 6. Data import (`scripts/import/`, Node 24 + `pg` + `@supabase/supabase-js`)

**Goal:** one command copies the Nest data into a Supabase project, keeping every id, then proves the copy matches. It runs against the local stack in this phase and against the remote project in phase 9. The data covers users, content, orders, contact messages and media files.

**Who does what:** only the user can make the dump (step 1). The script follows the working mode: the user writes it, unless they ask Claude to implement it.

**Checked (2026-12-01):**
- **Supabase docs (Context7):** `auth.admin.createUser({ id, email, password_hash, email_confirm })` accepts bcrypt and Argon2 hashes. The docs say a custom `id` "must be in UUID V4 format".
- **The local stack (GoTrue v2.198.0), tested with throwaway users that were then deleted:**
  - a **UUID v7 id is kept**
  - `$2b$` hashes (Nest's `bcrypt`) and `$2a$` hashes (Strapi) **sign in with the old password**
  - the hook adds `user_role`
  - `ban_duration` blocks sign-in (`user_banned`)

  That settles S14 locally. The remote project is checked by phase 9's dry run; the remap fallback from S14 stays in case it refuses v7 ids.
- **Source database:** Nest runs `postgres:18-alpine` (`api/docker-compose.yml`), and its schema uses `uuidv7()` defaults. So the dump restores only into Postgres 18; the local Supabase stack is 17.
- **Tools:** this machine has no `pg_dump`, `pg_restore` or `psql`. They run inside containers.
- **Files:** `api/uploads/` holds 220 files (7.9 MB), in one flat folder, with no resized copies.
- **npm:** `pg` 8.23.1 (2026-09-30) and `@types/pg` 8.23.1 (2026-08-17).

1. **The dump (the user, I1).**
   - Make it from the Nest database you want to copy: production for the real data, or the local Nest database for a rehearsal. Run it wherever you normally reach that database. For example, in its Postgres container:

     ```sh
     docker exec <nest-db-container> pg_dump -U <user> -d <db> \
       --format=custom --no-owner --no-privileges \
       --exclude-table-data=refresh_token --exclude-table-data=account_token \
       > simplefood.dump
     ```

     **The local Nest database** is the container `simplefood-postgres-1` (Compose project `simplefood`, started from the original's `api/`). From this repo's root:

     ```sh
     docker exec simplefood-postgres-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges --exclude-table-data=refresh_token --exclude-table-data=account_token' > scripts/import/data/simplefood.dump
     ```

     It's a full dump (schema and data), not `--data-only`, because the staging database in step 2 needs the tables. The token tables' rows are left out: they're session and email-link hashes, useless after the move.
   - Put it at `scripts/import/data/simplefood.dump` (git-ignored).
   - **It holds personal data:** emails, phones, addresses and password hashes. Never commit, paste or upload it, and delete it after phase 9. Claude never makes the dump and never opens it; Claude sees only what the script prints (step 8).
   - **Files:** the script reads `api/uploads/` by default. If production has newer uploads, copy its folder to `scripts/import/data/uploads/` and pass `--uploads scripts/import/data/uploads`.
2. **Staging database: a throwaway copy made from the dump.** The script reads from a Postgres 18 container restored from the file, never from a Nest database (I1).
   - `scripts/import/source.mjs up`:
     - runs `docker run -d --rm --name simplefood-import-source -p 127.0.0.1:54399:5432 -e POSTGRES_PASSWORD=import -v "$PWD/scripts/import/data:/data:ro" postgres:18-alpine`
     - waits for `pg_isready`
     - runs `pg_restore -U postgres -d postgres --no-owner --no-privileges --exit-on-error /data/simplefood.dump` inside the container
   - `scripts/import/source.mjs down` runs `docker stop simplefood-import-source`; `--rm` then removes the container and its anonymous volume.
   - **The container has its own name and port, and no named volume.** It's never the Compose project `simplefood` (I2) and never the original's volume.
   - Root `package.json`: `import:source:up` and `import:source:down`.
3. **Layout and tooling.**
   - `scripts/import/import.ts` is the CLI. `scripts/import/lib/` holds the pure code:
     - `map.ts`: source row → target row, per table
     - `uploads.ts`: the `/uploads/` rewrite
     - `excerpt.ts`: `toExcerpt`, ported from `api/src/blog/mappers/markdown-excerpt.ts` with its spec; phase 8's admin reuses it
     - `checks.ts`: the step 8 comparisons
   - **TypeScript run directly by Node 24** (type stripping), so there's no build step. That allows erasable syntax only: no `enum` and no parameter properties, and imports end in `.ts`. `tsc --noEmit -p scripts/import` checks the types, which needs `typescript` added at the root.
   - **Tests:** `node --test scripts/import/lib/`, Node's built-in runner, so no new test framework. CI's `db` job runs them and the type check; Prettier already covers `scripts/`.
   - **Dependencies:** `pg` and `@types/pg`, pinned. `@supabase/supabase-js` is already at the root.
4. **Connections** (`scripts/import/.env.local`, git-ignored by `.env*`; loaded with `node --env-file`):
   - `SOURCE_DATABASE_URL=postgresql://postgres:import@127.0.0.1:54399/postgres`
   - `TARGET_DATABASE_URL`:
     - locally: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
     - phase 9: the remote project's session-pooler string
   - `SUPABASE_URL` and `SUPABASE_SECRET_KEY`:
     - locally: the URL and service-role key from `supabase status`
     - phase 9: the project URL and an `sb_secret_…` key
   - **Guard:** the script refuses a target that isn't on `127.0.0.1`/`localhost` unless `--remote` is passed. It never prints a connection string.
5. **Read and map** (in memory: the data is small).
   - **`media`:**
     - `url` (`/uploads/<file>`) becomes `path` = `<id>.<ext>`, the phase 5 convention, with the extension lowercased
     - `formats` is dropped, but its URLs go into the rewrite map
     - the other columns are copied as they are
   - **Same columns, ids and `created_at`/`updated_at`:** `product_category`, `product`, `product_to_category`, `blog_category`, `blog_post`, `blog_post_to_category`, `menu`, `menu_item`, `site_settings`, `page`, `page_section`, `customer_order`, `order_item`, `contact_submission`.
   - **`blog_post.excerpt`** = `toExcerpt(text)` (S13).
   - **`app_user`** becomes an Auth user plus a profile (step 7).
   - **Not copied:** `refresh_token`, `account_token` and TypeORM's `migrations` table.
   - **The `/uploads/` rewrite** applies to every text and jsonb value: product descriptions, blog text, `page_section.data` at any depth, `site_settings` and `menu_item.link`.
     - `(https?://<host>)?/uploads/<file>` becomes `${SUPABASE_URL}/storage/v1/object/public/media/<path>`.
     - The map is built from `media.url` and every `formats.*.url`, so a link to a resized copy points at its original.
     - An unknown file is left as it is and reported as a warning, with the table and id.
6. **Pre-flight, before any write** (also the whole of `--dry-run`):
   - **Source:**
     - every `media` row has its file
     - files without a row are reported
     - every media id referenced in section data exists
   - **Target:**
     - the content tables are empty, or `--replace` is given
     - no Auth user has a source email under a different id
   - **Constraint dry run:** everything is inserted inside a transaction that's always rolled back.
     - Users are inserted straight into `auth.users`, as `seed.sql` does, so `handle_new_user` and the foreign keys run exactly as they will.
     - Each row is inserted under a savepoint, so every failure is collected. Each is reported as table, id and constraint name, never the value.
   - **Target checks stricter than Nest's**, where failures are likely:
     - `profiles`: a name without control characters; the phone pattern
     - `media`: the `folder` pattern; a non-empty `name`
     - `customer_order`: the phone pattern; a non-empty `name`
     - `page_section`: the JSON schema (S12)
   - **No silent fixes:** a failure stops the run. Each fix becomes an explicit mapping rule, listed in this plan and logged per id when it applies. An example is "an invalid profile phone becomes null".
7. **Write** (skipped with `--dry-run`), in this order:
   1. **`--replace`:**
      - truncate the content, order, contact and `media` tables
      - delete the Auth users whose ids are in the source (their profiles cascade)
      - remove the Storage objects at the source's paths

      Other Auth users are never touched; locally, the seed's test accounts stay.
   2. **Auth users** through the Admin API: `createUser({ id, email, password_hash, email_confirm: true, user_metadata: { name } })`.
      - Everyone is confirmed: they're existing customers, and with Confirm email on, an unconfirmed user couldn't sign in.
      - Blocked users get `updateUserById(id, { ban_duration: '876000h' })`, 100 years (Auth has no "forever"). Phase 8's `admin-users` function uses the same value to block, and `'none'` to unblock.
   3. **Files:** each `media` row's file goes to `media/<path>` with `contentType` = `mime`, `cacheControl: '31536000'` and `upsert: true`, so a rerun overwrites. Four uploads at a time.
   4. **One database transaction** (`pg`, as `postgres`):
      - the profiles' `role`, `phone`, `address` and `created_at`
      - then the tables in foreign-key order: `media` → `product_category` → `product` → `product_to_category` → `blog_category` → `blog_post` → `blog_post_to_category` → `menu` → `menu_item` → `site_settings` → `page` → `page_section` → `customer_order` (`overriding system value`) → `order_item` → `contact_submission`
      - `alter table public.customer_order alter column number restart with <max + 1>`
      - commit

   If step 4 fails, the users and files are already in: fix the cause and rerun with `--replace`. Profiles' `updated_at` becomes the import time, because the `moddatetime` trigger fires on update. Every other row keeps its timestamps, since those triggers don't fire on insert.
8. **Checks** (after every real run, and on their own with `--check`):
   - **Counts:** each table matches the source; Auth users = `app_user` rows; there's a Storage object for every `media` row
   - **No `/uploads/` left** in any text or jsonb column
   - **Images:** the number of products with an image equals the source's
   - **Section order:** for every page, the `(position, id)` sequence equals the source's
   - **`get_page(slug)`** returns every published page through the publishable key (RLS as anon)
   - **Order numbers:** the next `customer_order.number` is greater than every imported number
   - **Output:** counts, ids and warnings only. Never names, emails, phones, addresses or text, as `api/src/strapi-import` does.
9. **CLI:** `npm run import -- [--dry-run] [--replace] [--check] [--uploads <dir>] [--remote]`. It's `node --env-file=scripts/import/.env.local scripts/import/import.ts`.
10. **Tests** (`node --test`):
    - **The rewrite:** relative and absolute URLs, a resized copy, an unknown file, Cyrillic and encoded file names
    - **The excerpt:** the ported spec
    - **`path`** from a `media` row
    - **Errors:** pre-flight messages carry no values
11. **Done when:**
    - `npm run import:source:up` restores the dump, and `npm run import -- --dry-run` reports no failures
    - after `npm run db:reset`, `npm run import -- --replace` passes every check in step 8; running it again passes again
    - you sign in on the local stack with your own original account and its old password, and a staff account gets the right `user_role`
    - `npm run db:test` and the smoke scripts still pass (`npm run db:reset` brings back the seed afterwards)
    - `npm run import:source:down` has removed the staging container

- ✅ **Done (2026-12-01)**, implemented by Claude at the user's request, from a dump of the **local** Nest database.
  - **Files:**
    - `scripts/import/source.mjs` (`up` / `down`): the staging container
    - `scripts/import/import.ts`: the CLI (read → pre-flight → write → checks)
    - `scripts/import/lib/`: `map.ts`, `uploads.ts`, `excerpt.ts` and `checks.ts`, with tests
    - `scripts/import/tsconfig.json` (type check only) and `scripts/import/.env.example`
  - **Root `package.json`:**
    - `"type": "module"`, so Node runs the `.ts` files as ES modules
    - the scripts `import`, `import:source:up`, `import:source:down`, `import:test` (51 tests) and `import:typecheck`
    - pinned: `pg` 8.23.1, `@types/pg` 8.23.1, `typescript` 5.9.3 (the site's version), `@types/node` 24.19.2
  - **CI (`db` job):** `import:typecheck` and `import:test`. Prettier already covers `scripts/`.
  - **The source:**
    - 5 users: 4 customers with Strapi `$2a$` hashes, and 1 admin with a Nest `$2b$` hash; none blocked
    - 79 media rows (64 with resized copies), 219 referenced files plus 1 file that belongs to no row (not uploaded)
    - 41 products, 10 pages, 42 sections
    - 7 orders, all old Strapi orders with no items
    - 4 contact messages
    - the token tables are empty, as the dump excluded their rows
  - **Links:** the only upload links were 7 images in two sections (`contact`, `shipping`), as absolute URLs to Strapi's old dev server (`http://localhost:1338/uploads/…`). All were rewritten to Storage URLs, and each loads (200).
  - **Verified on the local stack:**
    - the dry run is clean (270 rows inserted, read back and rolled back)
    - the pre-flight catches a broken staging row: a bad profile phone, a bad media folder and invalid section data were each reported by id and constraint, without the value, and nothing was written
    - the import with `--replace` after `db:reset` passes every check
    - a second `--replace` run passes again, and `--check` alone passes
    - all 5 accounts keep their password hash, and get the right `user_role` claim (the admin included), checked through magic-link sessions without knowing any password
    - 79/79 Storage objects with `max-age=31536000`
    - `get_page` works as anon for all 10 published pages
    - the next order number is 8
    - `db:test` passes 391/391 on both the imported data and the seed
  - **Beyond the plan:**
    - **The checks compare every column of every row** against the planned rows, not just counts.
    - **The dry run also reads the rows back** and compares them, so type round-trips (microsecond timestamps, jsonb) are proven before anything is written.
  - **Deviations:**
    - **`rls:smoke` and `logic:smoke` assert the seed's content** (its pages and sections), so they pass only after `npm run db:reset`. `auth:smoke` passes on either. The local stack was left with the **imported** data, for phase 7.
    - **The ban path didn't run here,** because no source user is blocked. It was tested on local Auth beforehand (`ban_duration` → `user_banned`).
  - **Left for the user:**
    - sign in on the local stack with your own original account and its old password
    - phase 9: the same import into the remote project with `--remote`, from a fresh dump; production, if that's the source wanted

### 7. Site (`frontend/`)

**Goal:** the site stops calling the Nest API. Public pages read Supabase directly, accounts use Supabase Auth, and the two trusted writes (orders, contact messages) go through the site's own route handlers. The UI, the FSD layout and react-query stay; widgets keep their props.

**Scope:** everything runs against the **local** stack, which holds the imported data (phase 6). The remote project and Vercel come in phase 9.

**Checked (2026-12-02):**
- **Supabase docs (Context7):**
  - `@supabase/ssr` with Next: `proxy.ts` calls `getClaims()`; `setAll(cookies, headers)` gets the cache headers (`Cache-Control`, `Expires`, `Pragma`) to put on the response (since 0.10)
  - `onAuthStateChange`: events and `INITIAL_SESSION`; callbacks should stay quick
  - `signOut()` defaults to scope **`global`** (every device); `local` and `others` exist
  - CLI v3 env files: `env(…)` in `config.toml` reads `supabase/.env.local`, `supabase/.env`, then the root's; `config push` pushes those values too
- **Next 16.4.6 installed docs:**
  - `proxy.ts` sits at the same level as `app/`, so `frontend/proxy.ts`
  - `after()` works in route handlers, and on Vercel it uses `waitUntil`
- **The local stack (a throwaway user, deleted afterwards):**
  - a wrong `current_password` → `400 current_password_invalid`
  - a missing one → `400 current_password_required`
  - the same password → `422 same_password`
  - signing up an existing address → `user_already_exists`, no session
  - `updateUser({ email })` needs no current password, and sets `new_email`
- **Installed packages:** `@supabase/auth-js` 2.119.0's `ErrorCode` list
  - the multiple-client warning is per `storageKey`, so a second client with its own key is quiet
- **Cloudflare Turnstile docs:**
  - the test pair `1x00000000000000000000AA` (site key) / `1x0000000000000000000000000000000AA` (secret) always passes, on any host, `localhost` included
  - the test site key produces the token `XXXX.DUMMY.TOKEN.XXXX`; test secrets accept only that token, real secrets reject it
- **Vercel docs:**
  - Hobby cron jobs run at most once a day, within the scheduled hour (±59 min)
  - with `CRON_SECRET` set, Vercel sends `Authorization: Bearer <CRON_SECRET>`
  - Vercel overwrites `X-Forwarded-For`, so clients can't spoof it; `x-vercel-forwarded-for` carries the same value
- **npm (2026-12-02):** `@supabase/ssr` 0.12.7 (peers on `@supabase/supabase-js ^2.114.0`), `sanitize-html` 2.18.2, `@types/sanitize-html` 2.16.2, `@marsidev/react-turnstile` 1.6.3. The newer 1.6.4 and supabase-js 2.120.0 are under two weeks old.
- **Not verified yet:**
  - whether Supabase counts a daily REST select as activity against pausing (phase 9: watch the dashboard)
  - a report that Vercel is renaming Cron Jobs to "Schedules" (phase 9: check `vercel.json` still works)

**Sources:** [Turnstile testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/), [Vercel cron usage](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Vercel cron security](https://vercel.com/docs/cron-jobs/manage-cron-jobs), [Vercel request headers](https://vercel.com/docs/headers/request-headers).

**Concepts (new to the site):**
- **Three Supabase clients, one per job:**
  - **public** (publishable key, no session): the catalog, pages, blog, menus and settings, on the server and in the browser. Everyone, staff included, gets what an anonymous visitor gets.
  - **user** (`@supabase/ssr`, the session in cookies): the browser client for sign-in and "my" data; the server client for route handlers and `/auth/confirm`.
  - **admin** (secret key, server only): the two route handlers' RPCs. It bypasses RLS, so it never touches anything a request names except through the RPCs.
- **Why not one user client for everything:** RLS lets staff read drafts, unavailable products and **every** order. Signed in as an editor, a user-client blog list would show drafts, and an unfiltered "my orders" would list the whole shop's orders.
- **The session is in cookies now:**
  - supabase-js refreshes the token in the browser
  - `proxy.ts` refreshes it for server code
  - the hand-written refresh, `authFetch` and the `/api/auth/*` routes go
  - **Trade-off (accepted in the stack proposal):** `@supabase/ssr` cookies are readable by page scripts, refresh token included, where Nest kept it `HttpOnly`. The sanitizing (step 6) is what keeps scripts off the pages.
- **Errors keep one shape for the widgets:** `ApiError` stays. Supabase errors are converted to it, so `errorMessage()` and `fieldErrors()` keep working, and the call sites barely change.

1. **Upgrade Next** 16.2 → the current 16.x (carried-over audit item).
   - ✅ **Done early (2026-12-01)**, after phase 5, at the user's request: `next` and `eslint-config-next` 16.2.0 → **16.4.6** (npm `latest`, released 2026-11-09), `react` and `react-dom` 19.2.4 → **19.2.9**, all pinned exactly.
     - **Clears** the `next` advisories (critical: denial of service with Server Components; also proxy bypasses, cache poisoning, image optimizer DoS; fixed in 16.4.5+) and those in Next's own `postcss` and `sharp`.
     - **Breaking changes checked** in the installed docs (`upgrading/version-16.md`, the 16.3/16.4 version histories): the removed flags `experimental.viewTransition` / `appNewScrollHandler` and the `unstable_*` APIs aren't used here. Nothing to change in code.
     - **New in 16.3+:** `next dev` writes a managed "agent rules" block into `frontend/AGENTS.md` when it detects a coding agent (`agentRules`, on by default). `frontend/.claude/CLAUDE.md` already says the same; commit the file if it appears, or set `agentRules: false`.
     - **Verified:** lint, typecheck, Jest (112), `next build`, and `next start` serving a Storage PNG from the local stack as WebP (a year's cache, `MISS` then `HIT`; another bucket and `q=90` refused with 400).
     - **Still open:** `npm audit` lists 26 transitive advisories (1 critical: `cross-spawn` under ESLint/Jest, Windows only). All are in dev or build tools (ESLint, Jest, `sass`, `postcss`), none in code the site serves, and `npm audit fix` (no `--force`, lockfile only) fixes them all.
2. **Dependencies and env.**
   - **`frontend/package.json`**, all pinned exactly:
     - `@supabase/supabase-js` **2.119.0** (the root's version, so the repo has one)
     - `@supabase/ssr` 0.12.7
     - `sanitize-html` 2.18.2 and `@types/sanitize-html` 2.16.2 (Nest used 2.18.1)
     - `@marsidev/react-turnstile` 1.6.3, or a hand-written widget: it's one script tag plus `turnstile.render()`. The library handles React's double effects and `reset()`.
   - **Remove:** `openapi-typescript` and the `api:types` script.
   - **`frontend/.env.example`** (and your `.env.local`):
     - **delete** `DEV_API_URL`, `PROD_API_URL` and `NEXT_PUBLIC_API_URL`
     - **keep** `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; the key is now required
     - **add, server only:**
       - `SUPABASE_SECRET_KEY` (local: `npx supabase status`)
       - `TURNSTILE_SECRET` (local: the test secret `1x0000000000000000000000000000000AA`)
       - `CRON_SECRET` (any long random string; `openssl rand -hex 32`)
     - **add, public:** `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (local: the test site key `1x00000000000000000000AA`)
   - **`next.config.ts`:**
     - delete the `env` block, `PHASE_PRODUCTION_BUILD` / `STAGING` and the three Nest `remotePatterns`
     - keep the Storage pattern, `dangerouslyAllowLocalIP`, `minimumCacheTTL` and (until phase 9) `output: "standalone"`
     - fail the build early if `NEXT_PUBLIC_SUPABASE_URL` or the publishable key is missing
3. **Supabase clients and the proxy** (`src/shared/supabase/`). Separate entry points, no `index.ts`, so a Client Component can never pull in the secret key:
   - **`public.ts`:** `publicClient`, one module-level client for both sides:
     ```ts
     export const publicClient = createClient<Database>(url, publishableKey, {
       auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "sb-public" },
     });
     ```
     The own `storageKey` keeps supabase-js from warning about two auth clients in one browser.
   - **`client.ts`:** `supabase()` = `createBrowserClient<Database>(url, publishableKey)`. It's a singleton in the browser already.
   - **`server.ts`** (`import "server-only"`): `async function createClient()` = `createServerClient<Database>` over `await cookies()`.
     - `getAll` returns the request's cookies
     - `setAll(cookiesToSet, headers)` sets them inside `try {}`: Server Components can't write cookies, and the proxy has already refreshed the session by then
   - **`admin.ts`** (`import "server-only"`): `adminClient()` with `SUPABASE_SECRET_KEY`, no session (`persistSession: false`, `autoRefreshToken: false`). It throws a clear error if the key is missing.
   - **`proxy.ts`** (session refresh), and `frontend/proxy.ts`, which only calls it:
     ```ts
     export async function updateSession(request: NextRequest) {
       let response = NextResponse.next({ request });
       const supabase = createServerClient<Database>(url, publishableKey, {
         cookies: {
           getAll: () => request.cookies.getAll(),
           setAll(cookiesToSet, headers) {
             cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
             response = NextResponse.next({ request });
             cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
             // Cache-Control/Expires/Pragma: a CDN must never cache a Set-Cookie
             Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
           },
         },
       });
       await supabase.auth.getClaims(); // refreshes an expired token; nothing between this and the return
       return response;
     }
     ```
     - **Check `setAll`'s exact signature** in the installed `@supabase/ssr` typings before copying.
     - **Matcher:** every path except `_next/static`, `_next/image`, `favicon.ico` and image and font files.
     - **No redirects in the proxy.** The account page decides on the client, as today. The proxy only keeps the cookies fresh.
4. **Types and errors** (`src/shared/api/`).
   - **`types.ts`, by hand, with the same exported names.** About 30 files import `Settings`, `MenuItem`, `SectionOf`, `Media` and the rest from `@/shared/api`, and they stay untouched.
     - Port each from `schema.ts`, with these changes:
       - **`Media`** = phase 5's `StorageMedia` (`{id, path, alt, width, height}`); `url` and `formats` go
       - **`User`:** `{id, name, email, phone, address, role, createdAt, pendingEmail}`. `emailVerified` goes: Auth refuses unconfirmed sign-ins, so a signed-in user is confirmed. `pendingEmail` is `new_email` during an email change.
       - **`Order`** (history) = `PlacedOrder` plus `legacyItemsText` (`customer_order.legacy_dishes_text`)
       - **Enums** (`ShippingMethod`, `MenuKey`, the order status, the role) come from `Database["public"]["Enums"]`
       - **The section union** (`PageSection`, `SectionOf`, `SectionItem`): exactly `get_page`'s output (phase 4 kept the DTO field names, camelCase)
     - Delete `schema.ts` and `AuthResult`.
   - **`client.ts`** shrinks to `ApiError`, `FieldError` and `errorFromResponse`, plus a `postJson(path, body)` for the site's own two routes. `apiFetch`, `apiRequest`, `apiUrl`, `apiBaseUrl` and `Query` go.
   - **`supabaseErrors.ts`:** `toApiError(error: AuthError | PostgrestError): ApiError`. It keeps the Supabase code (`error.code`) as the `ApiError` code; network failures become `NETWORK_ERROR` (status 0).
   - **`errors.ts`:** messages and fields for the new codes:

     | Code | Field | Message (draft, adjust freely) |
     |---|---|---|
     | `invalid_credentials` | | Невірна пошта або пароль. |
     | `email_not_confirmed` | | Спершу підтвердьте пошту: посилання в листі. (with "send again", step 7) |
     | `user_banned` | | today's `ACCOUNT_BLOCKED` text |
     | `user_already_exists`, `email_exists` | `email` | today's `EMAIL_TAKEN` text |
     | `current_password_invalid` | `currentPassword` | today's `WRONG_PASSWORD` text |
     | `current_password_required` | `currentPassword` | Введіть поточний пароль. |
     | `same_password` | `newPassword` | Новий пароль збігається з поточним. |
     | `weak_password` | `password` / `newPassword` | Пароль закороткий (щонайменше 8 символів). |
     | `otp_expired` | | today's `INVALID_TOKEN` text |
     | `captcha_failed`, `CAPTCHA_FAILED` | | Перевірка «я не робот» не пройшла. Спробуйте ще раз. |
     | `over_email_send_rate_limit` | | Забагато листів за годину. Спробуйте пізніше. (S15 addendum) |
     | `email_address_not_authorized` | | На цю адресу зараз не можемо надіслати лист. (S15 addendum: the built-in mailer reaches team members only) |
     | `over_request_rate_limit`, any 429 | | today's 429 text |

     - **The 429 text:** without `Retry-After` it reads "спробуйте пізніше", not today's "за 1 хв". `hit_rate_limit` doesn't return when the window ends.
     - **Check violations (`23514`) on `profiles`:** map the constraint name in `error.message` to its field (`CHK_profiles_phone` → `phone`, and so on).
   - **Delete** `src/shared/session/{authFetch,refresh}.ts` and their tests.
     - `store.ts` keeps `status` (`unknown | authenticated | anonymous`) and loses `accessToken`.
     - `notFoundOn404` stays: the entity APIs throw `ApiError(404)` for a missing row.
5. **Public reads** (`entities/*/api/api.ts`). Each uses `publicClient`, selects only the columns it maps, and maps rows to the `types.ts` shapes in a pure `mappers.ts` with Jest tests. The query keys and hooks stay.

   | Entity | Query | Notes |
   |---|---|---|
   | `Settings` | `site_settings` with `share:media!seo_share_image_id(id,path,alt,width,height)`, `.single()` | `seo` from `seo_title`, `seo_description` and the image |
   | `Menu` | `menu_item` with `menu!inner(key)`, `.eq("menu.key", key)`, ordered by `item_group`, `position`, `id` | `class_name` → `className`, `item_group` → `group`; the enum's declared order puts `main` first (check it) |
   | `Page` | `rpc("get_page", { p_slug })` | `null` → `ApiError(404)`; sanitize the HTML fields (step 6) |
   | `Blog` list | `blog_post` with `image:media!image_id(…)` and `categories:blog_category(id,name,slug)`, `{ count: "exact" }`, `.range()`, ordered by `published_at desc, id` | see the category filter below; `excerpt` only, never `text` (S13) |
   | `Blog` post | the same plus `text`, the SEO columns and the share image, `.eq("slug", slug).maybeSingle()` | `null` → `ApiError(404)` |

   - **Filtering posts by a category slug** without losing the post's other categories: embed the relation twice, `categories:blog_category(id,name,slug), only:blog_category!inner(slug)`, then `.eq("only.slug", category)`.
   - **Published only, explicitly** (`.not("published_at", "is", null).lte("published_at", now)`), although RLS already does it for anon. It costs nothing and holds even if someone switches the client.
   - **`Paginated<T>`** keeps `{data, meta: {page, pageSize, total, pageCount}}`, from `count` and the range.
   - **One request per render for SEO.** `generateMetadata` (`PageSEO`) and the page both load the page and the settings. Nest's GETs were deduped by Next's fetch memoization; `get_page` is a POST RPC, so it isn't.
     - Wrap the server-side loaders in React's `cache()`: `getPage(slug)` and `getSettings()` in each slice's `index.server.ts`.
     - `PageSEO` and the pages (`Subpage`, `NewsPost`, `MainLayout`) call those; `fetchQuery` keeps feeding the client cache.
   - **Media:**
     - `MediaImage` uses `storageImageProps`, and its `format` prop becomes **`sizes`**. Size each caller from its layout (e.g. `ShopCartItem` ≈ `"96px"`, `ProductCard` ≈ `"(max-width: 768px) 50vw, 25vw"`).
     - `PageSEO` uses `storageUrl`.
     - Delete `mediaUrl`, `imageProps`, `prefixContentImages` and their tests. The import already rewrote content images to Storage URLs.
   - **The cart in `localStorage`** holds `Media` objects of the old shape. On `localhost:3000`, a cart left over from the Nest-era site would break `MediaImage`. Bump the persist `version` with a `migrate` that empties old carts.
6. **Sanitizing (S11):** `src/shared/lib/sanitize.ts`, a port of `api/src/common/html/sanitize.ts`, with its spec.
   - **`sanitizeRichHtml(html)` and `sanitizeEmbed(html)`:** the same allow-lists, styles, `EMBED_HOSTS` and the `rel="noopener noreferrer"` rule. Images allow only `http`/`https`: content images are full Storage URLs now.
   - **Called in the mappers, never in widgets:**
     - `Product.description` (inside `get_page`'s products)
     - the rich fields from Nest's `RICH_HTML_FIELDS`: `image-banner.text`, `video.description`, `content.content`, `contact.content` and `contact.secondaryContent`
     - embeds from `EMBED_FIELDS`: `content.embedCode`, `contact.mapEmbedCode`; `null` when nothing allowed is left
   - **The render sites** (`ContentBlock`, `ProductCard`, `VideoWidget`, `ContactUs`, `ImageBanner`) drop `prefixContentImages` and render the already-clean string.
   - **Bundle cost:** the mappers also run in the browser (react-query refetches), so `sanitize-html` ships to the client. Note its size in the `next build` output. It's the price of one code path; Nest cleaned on save instead.
7. **Auth.**
   - **Turnstile (moved here from phase 2):**
     - **Create the widget** in the Cloudflare dashboard (new account or widget, I3). Hostnames: `localhost` and, in phase 9, the Vercel domain. Locally, the test keys from step 2 are enough.
     - **`supabase/config.toml`:**
       ```toml
       [auth.captcha]
       enabled = true
       provider = "turnstile"
       secret = "env(SUPABASE_AUTH_CAPTCHA_SECRET)"
       ```
       - `supabase/.env.local` (ignored by `.env*`): `SUPABASE_AUTH_CAPTCHA_SECRET=1x0000000000000000000000000000000AA`
       - `supabase/.env.example`: the same line, tracked
       - then `npm run db:stop && npm run db:start`
     - **CI's `db` job** starts the stack, so give it the same test secret as a job `env` (it's public).
     - **Phase 9 warning:** `supabase config push` pushes values from `.env.local` too. Run `supabase config diff` first, and set the real secret for the remote project. *(Phase 9, step 1 renamed the variable to `AUTH_CAPTCHA_SECRET`: a `SUPABASE_*` name overrides the production block.)*
     - **Captcha now guards every password sign-in, sign-up, reset and resend.** Each needs `options: { captchaToken }`.
       - **The smoke scripts:** `auth-smoke`, `rls-smoke` and `logic-smoke` send the test token `XXXX.DUMMY.TOKEN.XXXX`
       - **The admin's login (phase 8)** needs the widget too; noted there
       - Admin API calls (the import, the seed) aren't affected
     - **The component:** `shared/ui/forms/Turnstile`, from `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. It reports the token to Formik and exposes `reset()`.
       - Tokens are single-use and expire after 5 minutes, so reset the widget after every submit, success or failure.
       - Submit stays disabled until there's a token.
   - **Session (`src/app/SessionBootstrap`, `features/Auth/model/session.ts`):**
     - subscribe once with `supabase().auth.onAuthStateChange`
       - `INITIAL_SESSION` / `SIGNED_IN` with a user → load the profile if the user id changed, then status `authenticated`
       - no session → status `anonymous`
       - `USER_UPDATED` → reload the profile (`pendingEmail`)
       - `SIGNED_OUT` → clear the user and remove the `myOrders` queries
     - keep the callback quick: start the profile load and don't wait for it; events are delivered in order
     - **The profile:** `profiles` `.select("id,name,email,phone,address,role,created_at").eq("id", user.id).single()`, plus `user.new_email`. It lives in `entities/User/api`.
     - Remove `restoreSession`'s legacy `localStorage` cleanup only if you're sure no browser still has the Strapi keys. It's harmless to keep.
   - **`app/auth/confirm/route.ts`** (`GET`), where the templates link (phase 2):
     ```ts
     const TYPES = ["email", "recovery", "email_change"] as const;
     // next: relative paths only ("/…"; not "//…" or "/\…"): never an open redirect
     const next = safePath(searchParams.get("next")) ?? "/account";
     if (tokenHash && isType(type)) {
       const { error } = await (await createClient()).auth.verifyOtp({ type, token_hash: tokenHash });
       if (!error) redirect(next);
     }
     redirect(`${next}?link=invalid`);
     ```
     - `verifyOtp` sets the session cookies through `server.ts`, and `redirect()` keeps them.
     - **Two kinds of "success":** the first link of a double-confirmed email change returns no error and no new session (the other address must confirm too). The account page shows that from `pendingEmail`.
     - **Mail scanners** that pre-open links (some corporate mail filters) can spend the single-use token. The "send again" actions below are the fallback.
     - **Test** `safePath` with `"/account"`, `"//evil.com"`, `"/\\evil.com"`, `"https://evil.com"`, `""` and `null`.
   - **The forms** (each in `features/Auth/model/hooks.ts`, which now calls `supabase().auth`):
     - **Sign in:** `signInWithPassword({ email, password, options: { captchaToken } })`.
       - On `email_not_confirmed`, show a "send the link again" button: `auth.resend({ type: "signup", email, options: { captchaToken } })`.
     - **Sign up:** `signUp({ email, password, options: { data: { name, phone }, captchaToken } })`.
       - **No session comes back** (confirmations on). Replace the form with "check your inbox" and the "send again" button; today's flow signed the user in at once.
       - Treat `user_already_exists` as `EMAIL_TAKEN` (that's what the local stack returns). Also treat an empty `user.identities` as "check your inbox": hosted projects may answer that way instead.
       - **The phone:** `handle_new_user` stores only the name, and nobody can update the profile before confirming. Add a migration `…_signup_phone.sql`:
         - `create or replace` the function to also store `raw_user_meta_data ->> 'phone'`, trimmed, **only if** it matches the `CHK_profiles_phone` pattern (otherwise `null`), so a bad value never blocks a sign-up
         - the user can edit metadata later, but the trigger runs on insert only
         - extend the pgTAP profile test (valid → stored, invalid → `null`), then `db lint` and `db:types`
     - **Sign out:** `signOut({ scope: "local" })`, as Nest's logout (this device only). The default `global` would end every device.
     - **Forgot password** (`ModalResetPassword`): `resetPasswordForEmail(email, { captchaToken })`; no `redirectTo` (the template builds the link). The answer stays the same whether or not the address exists.
     - **Reset password** (`/reset-password`; the link signs the user in through `/auth/confirm`):
       - no session, or `?link=invalid` → "the link is invalid or expired; request a new one"
       - otherwise `updateUser({ password })`: email-link sessions don't need `current_password` (phase 2). Then `signOut({ scope: "others" })`: Nest ended every other session on reset.
       - `current_password_required` here means a normal session, not a link: show the same "request a new link" text
       - **Deviation:** the user stays signed in afterwards; Nest signed them out
       - the page keeps `referrer: no-referrer` and `noindex`; `useHashToken` goes
     - **Change password:** `updateUser({ password: newPassword, current_password: currentPassword })`, then `signOut({ scope: "others" })`. The 401 retry in `useChangePassword` goes.
     - **Profile** (`UserInfoForm`):
       - `name`, `phone` and `address` via `from("profiles").update(…).eq("id", id).select(…).single()`; the column grants allow exactly these
       - a new email via `auth.updateUser({ email })`, then "confirm the change in **both** inboxes" (`double_confirm_changes`)
       - **Deviation:** the current-password field for email changes goes. Supabase doesn't check it, and confirming from the old inbox protects the change instead.
     - **`UserInfo`:** "not confirmed / send again" becomes "change to `pendingEmail` pending" with `auth.resend({ type: "email_change", email: pendingEmail })`.
     - **Delete:**
       - `app/(main)/verify-email/` and `src/pages/verifyEmail`: confirmation links now land on `/auth/confirm` → `/account`
       - `useHashToken` and its test
       - `app/api/auth/` (all five routes and `_lib`)
   - **Account page messages:** `?link=invalid` → "the link is invalid or expired" with the "send again" action.
8. **"My" data** (`entities/Order`, `entities/User`, with the user client):
   - **My orders:**
     ```ts
     .from("customer_order")
     .select("id, number, status, shipping_method, name, email, phone, address, comments, subtotal, legacy_dishes_text, created_at, items:order_item(product_id, title, unit_price, quantity, line_total, position)", { count: "exact" })
     .eq("user_id", userId) // RLS lets staff read every order: never rely on it alone here
     .order("created_at", { ascending: false }).order("id")
     .order("position", { referencedTable: "order_item" })
     .range(from, to)
     ```
     Map it to `Order` (`legacyItemsText` for the old Strapi orders).
   - The hooks get `userId` from the user store and stay disabled until it's there.
9. **Route handlers (S6, S7):** `app/api/orders/route.ts` and `app/api/contact/route.ts`.
   - **Keep each `route.ts` thin.** The logic sits in each feature's `server/` folder, exported through its `index.server.ts`, as a function with injected dependencies (clients, mailer, Turnstile check), so Jest can test it without Next.
   - **Shared server helpers** (`import "server-only"`):
     - `shared/lib/turnstile/verify.ts`: `verifyTurnstile(token, ip)`. It POSTs `secret`, `response` and `remoteip` to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with a short timeout, and **fails closed** (no answer = refused).
     - `shared/lib/http/`:
       - `jsonError(status, code, message, details?)` in today's `{error: {status, code, message, details?}}` shape, with `Cache-Control: no-store`
       - `clientIp(request)`: `x-vercel-forwarded-for`, then the first `x-forwarded-for` entry, then `"local"`. On Vercel the platform sets these; locally every guest shares one key.
   - **`POST /api/orders`.** Body: today's `CreateOrder` plus `captchaToken` and `asUser: boolean`. Steps:
     1. Bad JSON → 400 `BAD_REQUEST`.
     2. `verifyTurnstile` fails → 400 `CAPTCHA_FAILED`.
     3. The user: `(await createClient()).auth.getClaims()` → `sub`.
        - If `asUser` is true and there are no claims → 401 `UNAUTHORIZED` ("sign in again").
        - This keeps Nest's rule: an order from someone who thinks they're signed in never silently becomes a guest's.
     4. Rate limit: `adminClient().rpc("hit_rate_limit", { p_key, p_max: 10, p_window: "1 hour" })`. The key is `order:user:<sub>` or `order:ip:<ip>`. `false` → 429 `TOO_MANY_REQUESTS`.
     5. Validate with yup (the `shared/lib/validation` fields, the address required for delivery) → 400 with `details` per field.
     6. `adminClient().rpc("place_order", { p_items, p_name, p_email, p_phone, p_shipping_method, p_address, p_comments, p_user_id })`:
        - omit `p_user_id` for guests
        - map errors as phase 4 recorded them (`error.message` is the code):

          | Code | Response |
          |---|---|
          | `PRODUCTS_UNAVAILABLE` | 409 with `details: JSON.parse(error.details)` |
          | `INVALID_ITEMS`, `ORDER_TOO_LARGE` | 400 |
          | `ACCOUNT_INACTIVE` | 401 |
          | SQLSTATE `23514` | 400 |
          | anything else | 500, logged by code only, without the database message |
     7. `after(async () => { … })`: `mailer().notifyShop(orderShopNotification(order, { registered: Boolean(sub) }))`, then `mailer().mailCustomer(orderConfirmation(order))`. Both never throw.
     8. 201 `{ data: order }` (`PlacedOrder`). `Checkout` takes `PlacedOrder` instead of `Order`.
   - **`POST /api/contact`.** Body: `{name, email, message, website, captchaToken}`.
     1. A filled honeypot (`website`) → 204 and nothing stored (as Nest).
     2. Turnstile, as above.
     3. Rate limit: `contact:<ip>:<lowercased email>`, 5 an hour.
     4. yup.
     5. `rpc("submit_contact", …)`.
     6. `after()`: `notifyShop(contactNotification(values))`.
     7. 204.
   - **Client side:**
     - `features/Order/placeOrder/api` and `features/Form/sendContactForm/api` call `postJson("/api/orders" | "/api/contact", …)` and throw `ApiError` from the response, as today
     - `CheckoutForm` keeps its 409 handling. It sends `asUser: status === "authenticated"` and the widget's token.
     - `ContactForm` gets the widget too
   - **Every request counts toward the limit, even a failing one** (as Nest).
10. **Keep-alive (S2):** `app/api/keep-alive/route.ts`.
    - `GET` only. It refuses with 401 unless `CRON_SECRET` is set **and** the header equals `Bearer ${CRON_SECRET}`, so an unset secret can't match `"Bearer undefined"`.
    - Then one cheap read: `publicClient.from("site_settings").select("id").limit(1)`. 204 on success, 500 otherwise; `no-store`.
    - `frontend/vercel.json`: `{ "crons": [{ "path": "/api/keep-alive", "schedule": "0 6 * * *" }] }`. Hobby allows daily at most, within the hour.
    - Phase 8 may add the audit log's 90-day cleanup here.
11. **Clean-up:**
    - **Delete:**
      - `src/shared/api/schema.ts`
      - `src/shared/session/{authFetch,refresh}.ts`
      - `app/api/auth/`, `app/(main)/verify-email/`, `src/pages/verifyEmail`
      - `useHashToken`
      - the old media helpers
      - `src/shared/lib/testing/fakeResponse.ts`, if nothing uses it any more
    - **Then nothing may mention the old API:** `grep -rn -E "API_URL|apiFetch|authFetch|/uploads|kozyr\.info|1339" frontend/src frontend/app frontend/next.config.ts` finds nothing.
    - **Update `frontend/README.md`** if it describes the API setup.
12. **Tests (Jest):**
    - **Mappers:** settings, menu, blog (list and post), page (each section type's sanitizing), orders and profile
    - **`sanitize.ts`:** the ported spec (scripts, `on*` attributes, `javascript:` links, `url()` styles, iframes from other hosts, `rel` on `_blank`)
    - **`toApiError` and the messages:** every code in the step 4 table, plus a `23514` on the phone
    - **`/auth/confirm`:** `safePath`; success redirects to `next`; failure redirects to `next?link=invalid`; an unknown `type` never calls `verifyOtp`
    - **The two route handlers** (mocked clients, mailer and Turnstile):
      - Turnstile refused
      - 429
      - 400 from yup
      - each RPC error code
      - `asUser` without a session → 401
      - guest vs signed-in `p_user_id` (never from the body)
      - mail sent through `after()` only on success
      - the honeypot
    - **Keep-alive:** no header, a wrong one, an unset `CRON_SECRET`, success
    - **The auth hooks:** `features/Auth/model/hooks.test.tsx`, rewritten against a mocked `supabase()` (sign-up without a session, the `scope` of each `signOut`)
    - **Delete** the tests of deleted code (`authFetch`, `session`, `client`'s fetch parts, the auth API).
13. **Update the plan:** tick phase 7 and record the deviations:
    - the reset leaves the user signed in
    - no current password for email changes
    - captcha on every auth call, smoke scripts included
    - the signup phone migration
    - anything else found
14. **Done when:**
    - lint, typecheck and Jest are green; `db:test`, `db lint` and the types check too (the phone migration)
    - all three smoke scripts pass with the test captcha token (`rls:smoke` and `logic:smoke` after `npm run db:reset`, as before)
    - `next build` succeeds without any `API_URL`, and the clean-up grep (step 11) finds nothing
    - **a browser run against the local stack** (`next dev`, then once more with `next build && next start`):
      - the homepage, all 10 imported pages and a news post (images from Storage, no console errors)
      - a news list filtered by category
      - register → the Mailpit link → `/account`, with the phone stored
      - sign out and in; a wrong password; "send again" for an unconfirmed address
      - a profile update; an email change confirmed from both inboxes
      - change password; then forgot password → reset
      - checkout as a guest and as a customer; a 409 per line, by making a product unavailable in Studio
      - my orders: the customer's own only, also when signed in as `editor@example.com`
      - the contact form; Mailpit shows the shop notifications
      - an imported account (your own) signs in with its old password: the last open item from phase 6
      - `curl` the keep-alive without and with the secret

- ✅ **Done (2026-12-02)**, implemented by Claude at the user's request. **Still open: the browser run** (see "Left for the user").
  - **Dependencies** (pinned): `@supabase/supabase-js` 2.119.0, `@supabase/ssr` 0.12.7, `sanitize-html` 2.18.2 (+ `@types/sanitize-html` 2.16.2), `@marsidev/react-turnstile` 1.6.3. `openapi-typescript` and `api:types` removed.
  - **Clients** (`src/shared/supabase/`): `publicClient()`, `supabase()` (browser), `createClient()` + `sessionUserId()` (server), `adminClient()` (server only), `updateSession()` behind `frontend/proxy.ts`.
  - **Types and errors** (`src/shared/api/`): `types.ts` by hand with the same names; `client.ts` is `ApiError`, `errorFromResponse`, `postJson`; `supabaseErrors.ts` (`toApiError`, `throwIfError`); `errors.ts` with the Supabase codes. `schema.ts` deleted.
  - **Public reads:** Settings, Menu, Blog and Page through `publicClient()` with tested mappers; React `cache()` loaders in each slice's `index.server.ts` (`getSettings`, `getPage`, `getBlogPost`) used by the layouts, pages and `PageSEO`.
  - **Sanitizing:** `src/shared/lib/sanitize.ts` (the Nest allow-list, its 35 spec cases ported), applied in the Page mapper to the rich and embed fields and product descriptions.
  - **Auth:** `features/Auth` on supabase-js (captcha on every call, `signOut` scopes, `current_password`, `updateUser({ email })`); `SessionBootstrap` follows `onAuthStateChange`; `app/auth/confirm/route.ts` (`confirmTarget`, `safePath`); the forms, the reset page and the account page rewritten. Deleted: `app/api/auth/*`, `verify-email`, `useHashToken`, `authFetch`, `refresh`.
  - **"My" data:** profile (`userApi.load/update`) and my orders (`.eq("user_id", …)`), with the profile's `pendingEmail`.
  - **Route handlers:** `app/api/orders` and `app/api/contact` (logic in each feature's `server/`, dependencies injected), `app/api/keep-alive` + `frontend/vercel.json` (daily at 06:00 UTC), `app/api/pages/[slug]` (see deviations).
  - **Database:** `20261202100000_signup_phone.sql` (`handle_new_user` stores a valid sign-up phone); `004_profiles` 9 → 12 assertions; **394 pgTAP in all**. `[auth.captcha]` on (Turnstile, `env(SUPABASE_AUTH_CAPTCHA_SECRET)` from `supabase/.env.local`; `supabase/.env.example` tracked); CI's `db` job gets the test secret.
  - **Smoke scripts:** `auth`, `rls` and `logic` send the test captcha token. New **`npm run site:smoke`** (`scripts/site-smoke.mjs`, 22 checks over HTTP against the running site; it cleans up after itself).
  - **Verification:**
    - frontend: lint clean, typecheck clean, **Jest 198 passed** (2 skipped: Mailpit), `next build` ok
    - `db:test` 394/394, `db lint` clean, types unchanged; import tests 51/51
    - `auth:smoke` 17/17 (imported data and seed); `rls:smoke` 18/18 and `logic:smoke` 10/10 after `db:reset`
    - `site:smoke` 22/22 with `next build && next start` (twice, imported data), with `next dev`, and on the seed: every published page 200 without `/uploads`, Storage images served as WebP, real 404s, `/api/pages`, sign-up → Mailpit → `/auth/confirm` → `/account` with session cookies and the phone stored, a spent link → `?link=invalid`, no off-site redirects, reset link → `/reset-password`, guest and signed-in orders (priced by the database, linked to the session's account), `asUser` without a session → 401, no captcha → 400, an unavailable product → 409 naming `items.1.productId`, field errors, the editor's unfiltered orders vs. their own, the phone check, contact 204 + shop email, the honeypot, the 6th message → 429, keep-alive 401/204
    - the clean-up grep (step 11) finds nothing in code; `frontend/README.md` rewritten
    - afterwards the local stack was re-imported (phase 6 command, all checks passed), so it holds the imported data again
  - **Deviations:**
    - **Pages reach the browser already sanitized.** `sanitize-html` (with `postcss`) put a 300 KB chunk (100 KB gzipped) into the client bundle, because the page query refetches in the browser. Now the Page mapper runs only on the server (`pageApi` is exported from `index.server.ts`), and the browser's refetches use **`GET /api/pages/[slug]`** (`fetchPage`). The client JS went from ~481 KB to ~422 KB gzipped, and no chunk contains the sanitizer.
    - **`resend({ type: "email_change" })` needs the captcha too** (checked on the local stack); the account page shows the widget when "send again" is clicked.
    - **Turnstile's test secret accepts any non-empty token** (checked), not only `XXXX.DUMMY.TOKEN.XXXX`; a missing token is still refused. Production uses the real secret.
    - **`/api/contact` validates before the rate limit** (the key needs a valid email); `/api/orders` keeps the plan's order.
    - **`next.config.ts` checks the Supabase env only for `dev`, `build` and `start`**, since `next/jest` loads the config without it.
    - **Jest transforms `htmlparser2` and its `dom*`/`entities` packages** (ES modules only), set in `jest.config.mjs`.
    - **The cart's storage version is 2**: older carts (Nest-era image shape) are emptied.
    - As planned: the reset leaves the user signed in (others signed out); no current password for email changes; `signOut({ scope: "local" })`.
  - **Found while building:**
    - signing up an existing address on the local stack → `user_already_exists` (mapped to the email field); the hosted service may instead answer without an error, which the form also shows as "check your inbox"
    - the 22 site checks consume real order numbers (sequence gaps) and count against the local rate limits (1 guest order and 6 contact messages per run)
    - `next dev` wrote the expected "agent rules" block into `frontend/AGENTS.md` (step 1); commit it
    - `npm audit --omit=dev` lists 2 advisories from `next` and `sass` (not from this phase); `npm audit fix` (step 1's open item) covers them
  - **Left for the user:**
    - **the browser run** of step 14 (no browser tool was available to Claude): forms, the Turnstile widget, the session listener, hydration and console errors; `frontend/.env.local` already holds the local values (test Turnstile keys, a random `CRON_SECRET`)
    - sign in with your own imported account and its old password (phase 6's last item)
  - **Carried over:**
    - **Phase 8:** the admin's login needs the Turnstile widget (noted in step 1 there)
    - **Phase 9:** the real Turnstile widget and secret (site env and `[auth.captcha]`), `CRON_SECRET`, `supabase config diff` before `config push`

### 8. Admin (`admin/`)

**Goal:** the react-admin app (react-admin 5.15, MUI 9) works against Supabase instead of the Nest API. It reads and writes the tables directly under RLS, calls the phase 4 functions, and uses one Edge Function for what needs the Auth admin API. The screens stay as they are; their data layer, sign-in and a few fields change.

**Scope:** everything runs against the **local** stack. Deploying the admin (a static Vercel project) is phase 9.

**Checked (2026-12-02):**
- **`ra-supabase-core` 4.0.0** (published 2026-11-13). Context7 has no entry for it, so I read the published package (README, typings, `src/`):
  - `supabaseDataProvider({ instanceUrl, supabaseClient })` takes the publishable key (`sb_publishable_…`) or a ready client. It's `@raphiniert/ra-data-postgrest` 2.6.0 with the session's token added.
  - **Filters:** `field` is `eq` by default; `field@op` picks an operator (`title@ilike`, `created_at@gte`); `@or: { … }` groups them; `ilike` splits the value into words.
  - **Updates** send only the changed fields (`PATCH …?id=eq.<id>`, `Prefer: return=representation`). `meta.columns` sets `select`. Lists ask for `count=exact`.
  - **`supabaseAuthProvider(client, { getIdentity, getPermissions })`:**
    - `login` passes its parameters to `signInWithPassword` as they are, so `{ email, password, options: { captchaToken } }` reaches Auth, though its type doesn't list `options`
    - **`checkError` signs the user out on any 403**, where Nest's admin stayed signed in ("not for your role")
    - **`logout` calls `signOut()`, scope `global`**: every device
  - peers on `ra-core ^5.8.0`; the admin has 5.15.6, whose `withLifecycleCallbacks` offers `before…`/`after…` for every method plus `beforeSave`/`afterSave`/`afterRead`
- **Supabase docs (Context7), Edge Functions:**
  - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` (JSON maps, key `default`) are in every function's env, locally and hosted
  - `withSupabase({ auth: 'user' }, handler)` from `npm:@supabase/server` verifies the caller's JWT, answers CORS preflights, and gives `ctx.userClaims`, `ctx.supabase` (the caller, under RLS) and `ctx.supabaseAdmin` (the secret key). Keep `verify_jwt` on for `auth: 'user'`.
  - npm: `@supabase/server` **1.9.2** (1.10.0 is a day old)
- **The local stack (a throwaway user, deleted afterwards):**
  - `resetPasswordForEmail` with the **secret key** needs no captcha, and the email goes out
  - `auth.admin.updateUserById(id, { ban_duration: '876000h' })` sets `banned_until`; `'none'` clears it
- **The Nest sources being ported:**
  - the admin's own `providers/` and `resources/`
  - `api/src/dashboard/services/dashboard.service.ts` (Kyiv's "today", the last 7 days, 5 latest orders)
  - Nest's media delete: allowed while in use; the foreign keys set the links to `null`
- **Not verified yet:**
  - whether `supabase start` serves `supabase/functions/*` by itself (CLI 3.2.0, `[edge_runtime] enabled = true`); otherwise `npx supabase functions serve`
  - whether the local gateway's `verify_jwt` accepts the stack's user tokens; if not, `verify_jwt = false` for this function only (`withSupabase` still verifies)

**Concepts:**
- **One map from screen to table.** Each react-admin resource keeps its name (so the URLs `#/products` stay) and maps to a **read source** (a table or an `admin_*` view with computed columns) and a **write table**. Computed columns (`category_ids`, `state`, `section_count`…) are dropped from every write.
- **Field names become snake_case** (S5): `image_id`, `published_at`, `created_at`… A find-and-replace in `resources/*.tsx`, with the TypeScript types from `database.types.ts`.
- **RLS is the guard; the UI only hides.** `canAccess` reads `user_role` from the JWT to hide menus and buttons; the database refuses the rest, whatever the browser sends.
- **One error translator.** PostgREST answers `{ code, message, details }`; the phase 4 functions put their code in `message` (`ORDER_MISMATCH`, `FORBIDDEN`…). A wrapper turns these into react-admin `HttpError`s with English messages and, where a field is to blame, `errors: { field: message }`, which the form shows next to the input.

1. **Dependencies and env** (`admin/package.json`, all pinned):
   - add `@supabase/supabase-js` 2.119.0 (as the site and the root), `ra-supabase-core` 4.0.0 and `@marsidev/react-turnstile` 1.6.3 (as the site)
   - the image resize is hand-written (step 6): no `browser-image-compression` (last release 2023)
   - **`admin/.env.example`** (tracked) and `admin/.env.local` (ignored): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_TURNSTILE_SITE_KEY` (the test key locally). All are public: Vite inlines `VITE_*` into the bundle, so no secret ever goes there.
   - **`vite.config.ts`:** `base: '/'` (its own domain now, not `/admin/` on the API); remove the `/api` proxy.
   - **Delete** `providers/http.ts` and its test when step 3 replaces it.
2. **Migration `…_admin_views.sql`: read views and the dashboard.** All `with (security_invoker = on)`, `where (select public.is_staff())` (admins only where noted), `grant select … to authenticated`, plus `comment on view`:

   | View | Columns beyond the table's | For |
   |---|---|---|
   | `admin_product`, `admin_blog_post` (phase 4) | `category_ids`; **`admin_blog_post` gains `state`** (`create or replace view`, new columns at the end) | lists, forms |
   | `admin_page` | `state` (`draft` when `published_at` is null, `scheduled` when in the future, else `published`), `section_count` | pages list, the state filter |
   | `admin_menu` | `item_count` | menus list |
   | `admin_order` | `item_count` | orders list |
   | `admin_contact_message` | `handled` (`handled_at is not null`) | messages list, the "handled" filter |
   | `admin_user` (**admins only**: `has_role('admin')`) | `blocked` (`banned_until > now()`), `email_verified` (`email_confirmed_at is not null`) | accounts list |

   - **`public.admin_dashboard() returns jsonb`:** `security invoker`, `stable`, `set search_path = ''`, `FORBIDDEN` (42501) unless `is_staff()`, execute for `authenticated` only. A port of Nest's `DashboardService`:
     - `ordersByStatus` (all four statuses, 0 when none)
     - `ordersToday`: since midnight in `Europe/Kyiv`, `created_at >= date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv'`
     - `ordersLast7Days`, `unhandledMessages`
     - `latestOrders`: 5, by `created_at desc, id desc`
   - **pgTAP `supabase/tests/logic/120_admin_views.test.sql`:**
     - every view as editor, admin, customer and anon: staff see rows, the others none; `admin_user` admins only
     - `state` at the three boundaries (null, a minute ahead, a minute ago)
     - the counts
     - `admin_dashboard()`: an order at 23:30 Kyiv yesterday isn't "today"; `FORBIDDEN` for a customer
     - `010_grants`: the views' privileges, the function's execute rights
   - Then `db lint`, `npm run db:types`; CI checks both.
3. **Client and sign-in** (`src/providers/`):
   - **`supabase.ts`:** `createClient<Database>(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)` with the default browser storage. The admin has its own origin, so its session is separate from the site's.
   - **`authProvider.ts`:** `supabaseAuthProvider(supabase, { getIdentity, getPermissions })`, then override four methods:
     - **`login({ email, password, captchaToken })`:**
       - `signInWithPassword({ email, password, options: { captchaToken } })`
       - then `getClaims()`: if `user_role` isn't `editor` or `admin`, `signOut({ scope: 'local' })` and throw "This account has no access to the admin". Customers share the same Auth users.
     - **`logout`:** `signOut({ scope: 'local' })`, this device only, as Nest's.
     - **`checkError`:** reject (sign out) only on 401 or `AuthSessionMissingError`. A 403 or `42501` means "not for your role": stay signed in and show the error.
     - **`canAccess`:** from `user_role`, with Nest's rules: `users` (and `audit-log`, step 8) for admins only; deleting `contact-messages` for admins only; everything else for staff.
     - `getIdentity`: `{ id, fullName }` from `profiles` (one select); `getPermissions`: the `user_role` claim.
   - **`Branding.tsx` `LoginPage`:**
     - add the Turnstile widget (`VITE_TURNSTILE_SITE_KEY`); submit stays disabled until there's a token, and the widget is reset after each try
     - show Auth's codes in English: `invalid_credentials`, `captcha_failed`, `user_banned`, `email_not_confirmed`
   - **Role changes take effect at the next token refresh** (≤ 15 min, S9), as in Nest.
4. **Data provider** (`src/providers/dataProvider.ts`): `withLifecycleCallbacks(supabaseDataProvider({ instanceUrl, supabaseClient }), callbacks)`, wrapped once more for the resource map and the errors.
   - **The resource map** (`src/providers/resources.ts`, tested):

     | Resource (URL) | Read | Write | Search (`q`) |
     |---|---|---|---|
     | `products` | `admin_product` | `product` | `title` |
     | `product-categories` | `product_category` | same | `name` |
     | `pages` | `admin_page` | `page` | `title`, `slug` |
     | `page-sections` | `page_section` | same | — |
     | `menus` | `admin_menu` | `menu` | — |
     | `menu-items` | `menu_item` | same | — |
     | `blog-posts` | `admin_blog_post` | `blog_post` | `title` |
     | `blog-categories` | `blog_category` | same | `name` |
     | `media` | `media` | same | `name` |
     | `orders` | `admin_order` | `customer_order` (status only, step 5) | `name`, `phone`, `email`; `number` when `q` is a number |
     | `contact-messages` | `admin_contact_message` | `contact_submission` | `name`, `email`, `message` |
     | `users` | `admin_user` | none: `set_user_role` and the Edge Function | `name`, `email` |
     | `settings` | `site_settings` (id 1) | same | — |
     | `audit-log` | `admin_audit_log` (step 8) | none | — |

   - **The wrapper:** reads go to "Read", writes to "Write"; it drops the computed columns and any `id` in the data from writes.
     - **`q`** becomes `{ '@or': { 'title@ilike': q, … } }`.
     - Strip `, ( ) * \` from `q` first: they're PostgREST filter syntax, and would break or widen the filter.
   - **Filters** become operators in `beforeGetList`:
     - orders `from` / `to` → `created_at@gte` / `created_at@lt`
     - `handled` and `blocked` → `eq.true` / `eq.false`
     - `categoryId` → a product id list from `product_to_category`, or a `category_ids@cs` filter on the view
   - **Lifecycle callbacks** (the steps the provider can't do on its own):
     - **products and blog posts:** `afterSave`: `rpc('set_product_categories' | 'set_blog_post_categories', { …, p_category_ids })` with the form's `category_ids`
       - A failure here leaves the row saved without its categories: say so in the notification. There's no transaction across two calls.
     - **blog posts:** `beforeSave`: `excerpt = toExcerpt(text)` (S13). Copy `scripts/import/lib/excerpt.ts` and its tests to `src/lib/excerpt.ts`: same input, same excerpt as the import.
     - **page sections and menu items:** `beforeCreate`: `position` = the current count in the page, or in the menu and group (Nest did this server-side). The reorder buttons call `reorder_page_sections` / `reorder_menu_items`; `ORDER_MISMATCH` → "The list changed; reload".
     - **contact messages:** `beforeUpdate`: `handled` → `handled_at` (`now()` as an ISO string, or `null`)
     - **settings:** the one row, `id` 1 (`SETTINGS_ID`); the SEO share image is `seo_share_image_id`
   - **Errors** (`src/providers/errors.ts`, tested). Every method's error becomes an `HttpError`:

     | From | Message | `errors` |
     |---|---|---|
     | `23505`, unique (`UQ_*` names) | "Already used" | the constraint's column (`slug`, `key`) |
     | `23514`, a table check | the check's sentence | the column, from the constraint name |
     | `23514` from the section trigger (S12) | its `details` ("`"red" does not match …`") | `data.<field>` from the detail |
     | `23503` (a missing category id) | "Category not found" | — |
     | `42501` / 403 | "Your role can't do this" | — |
     | `ORDER_MISMATCH`, `INVALID_TRANSITION`, `FORBIDDEN`, `OWN_ACCOUNT`, `NOT_FOUND` | `details` (the phase 3–4 sentence) | — |
     | anything else | the message, as today | — |

5. **The screens** (`src/resources/*.tsx`): sources to snake_case, plus:
   - **Orders:**
     - `nextStatuses` comes from `src/lib/orders.ts`, the same table as the database trigger (`new` → `processing`/`declined`, `processing` → `completed`/`declined`), with a test. The trigger stays the authority.
     - **Changing the status** (`adminActions.changeOrderStatus`): `supabase.from('customer_order').update({ status }).eq('id', id).eq('status', previous).select('id')`.
       - 0 rows → "The order changed meanwhile; reload" (Nest's `ORDER_STATUS_CHANGED`)
       - `INVALID_TRANSITION` → its sentence
     - The items: `order_item` by `order_id`, ordered by `position` (`ReferenceManyField`, or `meta.columns` with an embed); `legacy_dishes_text` as before.
   - **Pages:** `state` from the view; the section list uses `getManyReference('page-sections', { target: 'page_id' })`.
     - **Drop Nest's server-side `references` box** ("Linked records"): the section forms' own inputs already show the products, categories and images they point at.
   - **Users** (admins only):
     - list from `admin_user`
     - **role:** `rpc('set_user_role', { p_user_id, p_role })`; the save button calls it, not `update`
     - **block / unblock / "email a password-reset link":** buttons calling the Edge Function (step 7)
     - the note under the form stays ("…up to 15 minutes")
   - **Dashboard:** one `rpc('admin_dashboard')`; the links to filtered lists stay.
   - **Media and the pickers:** step 6.
   - **Settings:** `getOne('settings', { id: 1 })` and `update`.
6. **Media** (`src/components/media.tsx`, `src/lib/image.ts`):
   - **Thumbnails:** `storageUrl(path)`: `${VITE_SUPABASE_URL}/storage/v1/object/public/media/<path>`, each segment encoded, as the site's helper. They're full images (no transforms on Free, S10), so use `loading="lazy"` and CSS sizes.
   - **Upload,** in this order:
     1. **Resize and re-encode in the browser** (`src/lib/image.ts`, hand-written):
        - `createImageBitmap(file, { imageOrientation: 'from-image' })`, so phone photos stand upright
        - scale to at most 2560 px on the long side, draw on a canvas
        - `toBlob` in the same type: JPEG 0.85, PNG, WebP 0.85
        - re-encoding drops EXIF (location and camera data)
        - refuse anything that isn't JPEG, PNG or WebP before reading it (S10: no SVG)
        - the pure part (target size from width, height and the limit) has a Vitest test
     2. `id = crypto.randomUUID()`, `path = <id>.<ext>` (phase 5's convention; `jpg`, `png`, `webp`).
     3. `supabase.storage.from('media').upload(path, blob, { contentType, cacheControl: '31536000', upsert: false })`.
     4. Insert the row: `{ id, path, name: <the original file name>, mime, size: blob.size, width, height, alt, folder }`.
        - If the insert fails, remove the object, so no file is left without a row.
   - **Delete:** remove the object, then the row (S10). As in Nest, images still in use are allowed to go: the foreign keys set the links to `null`, and HTML or section data pointing at them shows a broken image.
   - **Edits:** `alt` and `folder` only (`WRITABLE.media`, as today).
7. **Edge Function `supabase/functions/admin-users/`** (`npx supabase functions new admin-users`, then `index.ts` and `deno.json`):
   - **The handler:** `withSupabase({ auth: 'user' }, handler)` from `npm:@supabase/server@1.9.2`. Body: `{ action: 'block' | 'unblock' | 'send-reset', userId }`. Steps:
     1. A **fresh** admin check: `ctx.supabase.from('profiles').select('role').eq('id', ctx.userClaims.id)` must be `admin`. Don't trust the JWT's `user_role` alone: it may be up to 15 minutes old, as `set_user_role` does (phase 3). Otherwise 403 `FORBIDDEN`.
     2. Not your own account → 400 `OWN_ACCOUNT`.
     3. **`block` of an admin:** refuse if they're the last active admin (another admin with `banned_until` null or past must exist) → 400 `LAST_ADMIN`. Read through `ctx.supabaseAdmin`, inside one function call.
     4. The action, with `ctx.supabaseAdmin`:
        - `block`: `auth.admin.updateUserById(userId, { ban_duration: '876000h' })`
        - `unblock`: `ban_duration: 'none'`
        - `send-reset`: `auth.resetPasswordForEmail(email)` (the secret key skips the captcha; checked). The email comes from `profiles`.
     5. 204. Errors use `{ error: { code, message } }`, without personal data.
   - **Logging:** one line per action: the action, the actor's id and the target's id, never emails.
   - **`config.toml`:** `[functions.admin-users]`, `verify_jwt = true` (the default; see "Not verified yet").
   - **Admin side:** `supabase.functions.invoke('admin-users', { body })`. supabase-js sends the session's token; map the error codes as step 4.
   - **Tests:** there's no Deno locally, so test over HTTP: **`scripts/functions-smoke.mjs`** (`npm run functions:smoke`, like the other smoke scripts, against the running stack):
     - as a customer, and as an editor → 403
     - as the seeded admin: block a throwaway user (sign-in then fails with `user_banned`), unblock (sign-in works), send a reset (the email is in Mailpit)
     - own account → `OWN_ACCOUNT`; the only admin blocked by another admin → `LAST_ADMIN` (make a second admin for the test, then delete it)
     - no token → 401
     - a browser preflight (`OPTIONS`) gets the CORS headers
8. **Audit log** (moved from phase 4, step 8, by the user on 2026-12-01). It replaces Nest's D11 log lines: who changed what in the admin, and when.
   - **Migration (`…_audit_log.sql`):**
     - **`public.audit_log`:** id, `at` (default `now()`), `actor` (`auth.uid()`, `null` for `service_role` and Auth's own updates), `table_name`, `record_id`, `operation` (`insert`, `update`, `delete`), and for updates `changed_columns text[]` (names only).
     - **Never the row's values,** so no emails, phones or messages end up in it.
     - **In `public`, not `private`** (a change from the earlier text): RLS on, one `select` policy for `has_role('admin')`, `grant select … to authenticated`, and no insert, update or delete grants. That gives "admins read, nobody writes" without granting `usage` on `private` to `authenticated`.
   - **One trigger function** `private.write_audit_log()`:
     - `after insert or update or delete … for each row` on the admin-written tables: content, menus, settings, media, profiles (roles), `customer_order` (status) and `contact_submission`
     - for updates, `changed_columns` = the keys whose values differ between `to_jsonb(old)` and `to_jsonb(new)`, without `updated_at`
     - it runs as `security definer` in `private`, so the writers need no rights on the log
   - **Known gap:** a block or unblock reaches `profiles` through Auth's sync trigger, so its entry has `actor` `null`. The Edge Function's log line names the admin.
   - **Reading:** the admin reads `audit_log` directly (`audit-log` resource), joined to `profiles` for the actor's name (`meta.columns` with an embed, or a view `admin_audit_log` with `security_invoker`).
   - **Retention:** delete entries older than 90 days.
     - A function `private.prune_audit_log()`, executable by `service_role` only, called from the keep-alive route (`adminClient().rpc(…)`).
     - Not in the trigger, which runs on every write.
   - **Admin screen:** a read-only list (time, actor name, table, record, operation, changed columns), with filters by table and actor.
   - **pgTAP:**
     - each operation on each audited table writes exactly one entry, with the right actor and changed columns
     - no values stored
     - customers and editors read nothing; an admin reads all
     - nobody can insert, update or delete entries directly
9. **Security headers for the static deploy** (`admin/vercel.json`, used in phase 9; Nest served its default CSP):
   - **CSP:**
     - `default-src 'self'`
     - `connect-src 'self' <supabase URL>` (REST, Auth, Storage and the function)
     - `img-src 'self' data: blob: <supabase URL>` (thumbnails; `blob:` for the upload preview)
     - `script-src 'self' https://challenges.cloudflare.com` and `frame-src https://challenges.cloudflare.com` (Turnstile)
     - `style-src 'self' 'unsafe-inline'` (MUI's emotion)
     - `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`
   - **Also:** `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.
   - **Locally:** `vite preview` doesn't apply `vercel.json`. Phase 9 checks the headers on the Vercel URL.
10. **Tests:**
    - **Vitest:**
      - the resource map and the write stripping
      - `q` → `@or` (and the stripped characters)
      - the filter mapping
      - the error translator (each row of step 4's table)
      - the auth overrides: captcha passed through, a customer refused and signed out, a 403 doesn't sign out, `logout` scope
      - `nextStatuses`
      - the image size maths
      - `toExcerpt` (the ported tests)
      - the media upload order (mocked: object then row, object removed when the row fails)
      - Keep `money` and `sections`.
    - **`npm run functions:smoke`** (step 7).
    - **The browser smoke** (`admin/scripts/smoke.mjs`, puppeteer-core with the installed Chrome) updated:
      - `ADMIN_URL=http://localhost:5173/`, a seeded admin and editor
      - the Turnstile test key passes by itself
      - it still changes data, so run it only on the local stack, then `npm run db:reset` or re-run the phase 6 import
      - its steps cover the "Done when" list
    - **CI's `admin` job** stays format, typecheck, lint and Vitest. Functions and the browser smoke need the running stack, as the other smoke scripts.
11. **Update the plan:** tick phase 8 and record the deviations and anything found (e.g. the gateway's `verify_jwt` result, and whether `supabase start` served the function).
12. **Done when:**
    - Vitest, typecheck, lint and format are green; `db:test` (with `120_admin_views` and the audit log), `db lint` and the types check too
    - `functions:smoke` passes, and the updated browser smoke passes against the local stack
    - **as an editor:**
      - edit a product's price, image and categories; reorder menu items; edit a page section (including bad section data, shown next to its field)
      - change an order's status (and get "changed meanwhile" from a second tab)
      - see each change on the site
      - the users and audit-log screens are hidden; calling `set_user_role` or the function directly is refused (an editor can read profiles: access matrix)
    - **as an admin:** change a role, block and unblock an account (its sign-in on the site fails, then works), email a reset link, and see the editor's changes in the audit log with the editor as the actor
    - **upload a phone photo:** it's ≤ 2560 px, upright, without EXIF, and shows on the site
    - a customer account can't sign in to the admin

- ✅ **Done (2026-12-02)**, implemented by Claude at the user's request.
  - **Database:**
    - `20261202110000_admin_views.sql`: `admin_page`, `admin_menu`, `admin_order`, `admin_contact_message`, `admin_user` (admins only), `admin_blog_post` + `state`; `public.admin_dashboard()` (Kyiv's day); the homepage guard (`HOME_PAGE`)
    - `20261202110100_audit_log.sql`: `public.audit_log` (RLS: admins read, nobody writes), the trigger `private.write_audit_log()`, `admin_audit_log`, `prune_audit_log()` (service_role)
    - pgTAP: `120_admin_views` (27), `130_audit_log` (20), `010_grants` 94 → 114, `001_schema` (the new table); **461 in all**
  - **Edge Function** `supabase/functions/admin-users/` (`withSupabase({ auth: 'user' })` from `@supabase/server` 1.9.2): `block`, `unblock`, `send-reset`; `[functions.admin-users]` in `config.toml`.
  - **Admin** (`admin/`):
    - `ra-supabase-core` 4.0.0, `@supabase/supabase-js` 2.119.0, `@marsidev/react-turnstile` 1.6.3
    - `providers/`: `supabase.ts`, `authProvider.ts` (the four overrides), `resources.ts` (the map, search, filters), `dataProvider.ts` (mapped provider + lifecycle callbacks), `errors.ts`, `actions.ts`; `http.ts` deleted
    - `lib/`: `excerpt.ts` (copy of the import's), `image.ts` (resize/re-encode), `orders.ts` (next statuses), `storage.ts`
    - every screen on snake_case; the login page with Turnstile; users (role via `set_user_role`; block, unblock and reset via the function); an audit-log screen; the dashboard from `admin_dashboard()`
    - `vite.config.ts` (`base: '/'`, no proxy, fixed test env), `.env.example`, `vercel.json` (CSP and headers)
  - **Site:** the keep-alive route also calls `prune_audit_log()` (with a test).
  - **Tests and scripts:**
    - Vitest **94** (the providers, the resource map, errors, auth overrides, image maths, excerpt, next statuses, sections)
    - `npm run functions:smoke` (8 checks)
    - `admin/scripts/smoke.mjs` rewritten for Supabase: 20 browser steps, puppeteer-core with the installed Chrome
  - **Verification:**
    - admin: format, typecheck, lint, Vitest and `vite build` clean
    - site: lint, typecheck, Jest 199 passed
    - `db reset` (all migrations from scratch), `db:test` 461/461, `db lint` clean, types regenerated
    - smoke: `auth` 17/17, `rls` 18/18, `logic` 10/10, `functions` 8/8 (on the seed); `site` 22/22 (imported data, `next dev`)
    - **the admin browser smoke, 20/20, no console errors, no unexpected HTTP errors** (imported data):
      - a customer is refused; the admin signs in and stays signed in after a reload
      - a 3000×1500 upload is stored at 2560×1280, no EXIF, a year's cache
      - product price, image and categories, seen through PostgREST as the site reads them
      - a check error under its field
      - homepage section order, a section's title, a new promo section last; the header menu order
      - an order to processing; "changed meanwhile" when another tab moved it
      - a message handled; the settings
      - block (the account's sign-in then fails with `user_banned`) and unblock
      - the audit log names the admin for products, orders and settings
      - an editor sees neither accounts nor the audit log
    - afterwards: the local stack was re-imported (all import checks passed) and Storage has no orphaned files
  - **Deviations:**
    - **No `LAST_ADMIN` check in the function.** With the fresh admin check and "never your own account", an active admin always remains (the caller), as phase 3 found for `set_user_role`. The one gap is two admins blocking each other at the same instant: Auth's ban API has no lock (recovery: unban in Studio). Recorded in the function's header.
    - **Section-data errors aren't put under a field:** the trigger's detail lists the problems without their path. The form shows them as one notification.
    - **`state` is a `case` in the two views,** not a `private` function: a function would have been callable by `authenticated` (caught by `005_auth`).
    - **The homepage guard is new in the database** (Nest's service rule; the admin writes tables directly now).
    - **After a write, a record with computed columns is read back from its view** (one extra GET), so `handled`, `state`, `category_ids`… are right on screen.
    - **An order's account:** admins see the name (a link to the account); editors see "Registered account" (they can't read `admin_user`).
    - **Thumbnails are the full images** (lazy-loaded), as planned.
    - **The audit log has entries with no actor** for the import's inserts (it inserts as `postgres`), as well as for bans; they age out after 90 days.
  - **Found while testing:**
    - **Saving a section wiped its data.** The type select is `disabled`, react-hook-form leaves disabled fields out of the submitted values, and without a type the clean-up kept no field (`PATCH {"data":{}}`).
      - Fixed: `toSave` takes the type from the stored record, and `sectionDataToSave` refuses an unknown type, with a test.
      - The form code predates phase 8, so the Nest-era admin may have had it too (not checked against the original).
    - **The dashboard's latest orders were `<a>` rows inside `<tbody>`** (invalid HTML; React logged it). The rows now navigate on click; the number is the link.
    - `supabase start` serves new functions only after `db:stop && db:start`, and the local gateway's `verify_jwt` accepts the users' tokens (both "Not verified yet" items above).
    - The admin smoke needed its own test data: it places two orders and a message through the RPCs (with the local secret key) instead of using up the imported ones.
  - **Left for the user:**
    - a look at the admin in a browser (`cd admin && npm run dev`, http://localhost:5173/, `admin@example.com` / `password123` or your own account)
    - **upload a real phone photo** (portrait, with GPS in its EXIF): it should be upright and carry no location; the automated test used a generated image without EXIF
  - **Carried over to phase 9:**
    - `supabase functions deploy admin-users`
    - the admin's Vercel project (root `admin/`, static), `VITE_*` env, its domain in the Turnstile widget's hostnames
    - check the CSP headers from `vercel.json` on the Vercel URL (`vite preview` doesn't apply them)

### 9. Deploy (new domain, no cutover: S17)

**Goal:** the site and the admin run on their own Vercel domains, against the remote Supabase project. The remote project holds the migrations, the Edge Function, the auth settings and the imported data. The original site keeps running, untouched (I1–I4).

**Scope:**
- **Repo:** small changes (step 1), committed before anything goes out.
- **Accounts:** Supabase, Vercel, Cloudflare Turnstile and Resend. Only you can work in their dashboards, and only you hold their secrets.
- **Every remote write is outward-facing:** `db push`, `functions deploy`, `config push`, the import, and the Vercel projects. Run each one yourself, or confirm it before Claude runs it.

**Checked (2026-12-02):**
- **The remote project, read-only (MCP and its public JWKS):**
  - no migrations and no Edge Functions yet
  - the JWT signing key is **ES256** (asymmetric). `withSupabase({ auth: 'user' })` needs that, since it rejects HS256 tokens.
- **Supabase CLI** (installed 3.2.0; npm `latest` 3.5.0; Context7 `/supabase/cli`, plus `--help` of the installed CLI):
  - **In v3, `db push` and `test db` target the local database by default.** Pass `--remote` for the linked project. Hosted writes ask once (default No), or take `--yes`.
  - `supabase test db --remote` enables pgTAP on the remote database for the run and drops it afterwards. Every test file here runs in `begin … rollback`.
  - `functions deploy [name]` reads `[functions.<name>]` from `config.toml`. `--use-api` bundles without Docker.
  - `config diff` is read-only. **Secrets are never compared**: they appear only in a "masked" note.
  - `config push` shows the diff, then asks once. Properties the file doesn't declare stay unchanged.
  - **`[remotes.<name>]`** with `project_id = "<ref>"` is merged over the base config whenever that project is the target, e.g. `[remotes.production.auth] site_url = …`.
  - **Value order: flag > shell env > project `.env*` files > `config.toml` (the matched `[remotes.*]` block over the base) > default.**
  - **A variable named `SUPABASE_<PATH>` overrides that config key.** Our `SUPABASE_AUTH_CAPTCHA_SECRET` in `supabase/.env.local` is exactly the override for `auth.captcha.secret`. So it beats any `[remotes.production]` block, and **`config push` would send the public test secret to production.** A test secret there accepts any token, so captcha would silently stop protecting anything. Step 1 renames the variable.
  - **An unset `env(NAME)` keeps the literal text `env(NAME)`.** Never push with the production variable unset (step 7 checks).
- **Supabase docs (Context7):**
  - The hosted `verify_jwt` check accepts user JWTs signed with the new asymmetric keys, so `admin-users` keeps `verify_jwt = true`.
  - Hosted functions get `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` by themselves, so `admin-users` needs no secrets.
- **Vercel docs (Context7 `/websites/vercel`):**
  - **Regions:** Hobby may pick any single region, with `"regions": ["dub1"]` in `vercel.json`. Static files go to every region anyway.
  - **Cron:** Hobby runs crons once a day, within the scheduled hour. The `crons` key in `vercel.json` is still documented: the docs moved under "Schedules", and the key is unchanged.
  - **Monorepo:** each project has its own Root Directory. "Skip unaffected projects" needs npm workspaces, which we don't use. Instead, an `ignoreCommand` in each `vercel.json` skips a build when nothing in that folder changed since the last successful deploy (`VERCEL_GIT_PREVIOUS_SHA`; exit 0 = skip, 1 = build). `VERCEL_ENV` is available there.
- **Next 16.4.6 docs (`node_modules/next/dist/docs`):**
  - Next detects the workspace root from the nearest lockfile. The repo has two (`/` and `frontend/`), hence phase 5's warning.
  - `turbopack.root` and `outputFileTracingRoot` pin it.
  - `output: "standalone"` is for self-hosting only.
- **The admin uses react-admin's hash router** (`#/products/…`), so its static deploy needs no SPA rewrite.
- **Settled in step 1 (2026-12-11, CLI 3.5.0, read-only `config diff`):**
  - the templates' and notifications' subjects are in the diff, and the CLI's source uploads each `content_path` file's HTML
  - `auth.rate_limit.email_sent` is "unmanaged": a push leaves it alone
- **Not verified yet:**
  - that the templates' HTML arrives (the diff lists only subjects): step 8's emails show it
  - whether a daily REST call counts as activity against pausing (watch the dashboard for a week)

**Concepts:**
- **Two Vercel projects, one repo.**
  - **The site** (`frontend/`): Next on Vercel functions in `dub1`, next to the database in eu-west-1.
  - **The admin** (`admin/`): static files only (Vite's `dist/`).
  - Both deploy on every push to `main` that touches their folder, through Vercel's Git integration.
- **Build-time vs. runtime env:**
  - `NEXT_PUBLIC_*` and `VITE_*` are inlined into the bundles at build time, so changing one needs a redeploy.
  - The server-only secrets (`SUPABASE_SECRET_KEY`, `TURNSTILE_SECRET`, `CRON_SECRET`, `SMTP_PASSWORD`) are read at runtime and never reach a bundle.
- **One config file, two targets.**
  - `config.toml` describes the local stack.
  - The `[remotes.production]` block holds what differs on the hosted project: the site URL, the redirect URLs and the captcha secret's variable.
  - `config diff` shows what a push would change, and secrets are the part it can't show.
- **The seed never goes remote.**
  - `supabase/seed.sql` holds test accounts with known passwords (`admin@example.com` / `password123`).
  - `db push` seeds nothing unless given `--include-seed`. **Never pass it.**
- **Remote data comes only from the import** (phase 6), from a dump file and the uploads copy (I1).

**Steps:**

1. **Repo changes (one commit before any remote step):**
   - **CLI pin:** `supabase` 3.2.0 → **3.5.0** in the root `package.json` (`npm i -D -E supabase@3.5.0`). The `--remote` and `[remotes]` behaviour above was read from current docs. Re-run `npm run db:test` locally.
   - **Rename the captcha variable** so it can't act as a `SUPABASE_*` override:
     - `config.toml` `[auth.captcha]`: `secret = "env(AUTH_CAPTCHA_SECRET)"`
     - `supabase/.env.example`, your `supabase/.env.local` and CI's `db` job `env`: `AUTH_CAPTCHA_SECRET=1x0000000000000000000000000000000AA`
     - then `npm run db:stop && npm run db:start`, and `npm run auth:smoke` still passes
   - **`config.toml`, the production block** (fill in the site domain in step 7, when you know it):
     ```toml
     # The hosted project (phase 9). Merged over the settings above when the
     # CLI targets this ref; everything not listed here is the same.
     [remotes.production]
     project_id = "tgwshauhfpvkeunwxfty"

     [remotes.production.auth]
     site_url = "https://<site>.vercel.app"
     additional_redirect_urls = ["https://<site>.vercel.app/**"]

     [remotes.production.auth.captcha]
     # The real widget's secret, from the shell at push time only (step 7).
     secret = "env(PRODUCTION_AUTH_CAPTCHA_SECRET)"
     ```
     - **Templates:** they use `{{ .SiteURL }}`, so their links point at the Vercel site once `site_url` is pushed.
     - **The project ref is already public** (`admin/vercel.json`'s CSP), so committing it reveals nothing new.
   - **`frontend/next.config.ts`:**
     - delete `output: "standalone"` and its comment
     - pin the root: `turbopack: { root: __dirname }` and `outputFileTracingRoot: __dirname`. The file uses `module.exports`, so `__dirname` is defined. Check that `npm run build` no longer warns about the inferred workspace root.
   - **`frontend/vercel.json`:** add `"regions": ["dub1"]` and an `ignoreCommand` (below). Keep the cron.
   - **`admin/vercel.json`:** add the same `ignoreCommand`. Keep the headers.
     - Skip builds for anything but production, and for commits that don't touch the folder:
       ```json
       "ignoreCommand": "[ \"$VERCEL_ENV\" = \"preview\" ] || git diff --quiet \"$VERCEL_GIT_PREVIOUS_SHA\" HEAD -- . || exit 1"
       ```
     - Exit 0 skips the build. This also avoids preview deployments, which would need their own Turnstile hostnames and redirect URLs.
   - **The import against the remote project:**
     - add the root script `"import:remote": "node --env-file=scripts/import/.env.remote scripts/import/import.ts --remote"`
     - `scripts/import/.env.remote` is git-ignored by `.env*`. `.env.example` documents both files.
   - **`scripts/remote-check.mjs` + `"remote:check"`:** read-only probes of the deployed system (step 8).
     - **Inputs:** `REMOTE_SUPABASE_URL`, `REMOTE_PUBLISHABLE_KEY`, `SITE_URL` and `ADMIN_URL`, from `scripts/.env.remote` (copy `scripts/.env.example`). All are public values: no secret key, ever. Without the two app URLs, their checks are skipped.
     - **Every probe must be refused or answer as listed:**
       - **as anon, through PostgREST:** `profiles`, `customer_order`, `order_item`, `contact_submission`, `audit_log` and every `admin_*` view return no rows (or 401/403)
       - **RPCs as anon:** `place_order`, `submit_contact`, `hit_rate_limit` and `prune_audit_log` → permission denied; `admin_dashboard` → `FORBIDDEN`
       - **Storage:** an upload to `media` is refused, and one imported image is public with `max-age=31536000`
       - **`get_page`:** `home` returns sections; a draft (if any) returns nothing
       - **Captcha:** a password sign-in with the test token `XXXX.DUMMY.TOKEN.XXXX` is **refused for the captcha**, not for the credentials. That proves the remote holds the real secret, which rejects the dummy token.
       - **`admin-users`:** `POST` without a token → 401
       - **The site:** `/` and one product page answer 200 with Storage image URLs; `/api/keep-alive` without the secret → 401; `/api/orders` without a captcha → 400
       - **The admin:** `/` answers 200 with the `Content-Security-Policy` from `vercel.json`
     - **Output:** status codes and pass/fail only, never row contents (personal data).
   - **Done when:** CI is green and the commit is pushed.
   - **✅ Done (2026-12-11)**, implemented by Claude at the user's request, tested on the local stack. Nothing remote was written.
     - **CLI 3.5.0**, not 3.6.0 (a day old then). `db:test` 461/461, `db lint` clean, generated types unchanged.
     - **The captcha variable is `AUTH_CAPTCHA_SECRET`.** The risk was real: in a scratch copy, a `SUPABASE_AUTH_SITE_URL` in `.env.local` beat the production block in `config diff`.
     - **`[remotes.production]`** also pins two hosted values that a push would have replaced with `supabase init`'s local defaults: the pooler (`max_client_conn` 200 → 100, `default_pool_size` 15 → 20) and `storage.vector` (off → on).
     - **Next:** no `standalone`; the root is pinned, and the two-lockfiles warning is gone.
     - **`ignoreCommand` compares with the last successful deploy,** not `HEAD^`: pushing several commits at once would have skipped a deploy when only an earlier one touched the folder. Redeploying by hand (after an env change): untick "Use project's Ignore Build Step".
     - **`import:remote` requires verified TLS** (new: `scripts/import/lib/target.ts`, 5 tests). `pg` connects unencrypted by default, and the pooler accepts that: names, addresses and password hashes would have crossed the internet in plain text. It also refuses `--remote` with local settings, and a database and an API from different places.
     - **`remote:check`:** 19 checks, 11 without the app URLs.
       - On the normal local setup it fails 4, each naming a test key.
       - On a production-like one (another site key, and Cloudflare's always-refusing secret) it passes 19.
       - With the production secret unset, it says so.
       - Beyond the plan: the bundles hold no secret key and no test site key; the private schema isn't exposed; anon can't write; `/auth/confirm` stays on the site.
     - **Regression:** `auth` 17, `functions` 8, `site` 22 smokes; site Jest 199, admin Vitest 94, import tests 56.
     - **Noticed, not changed:** right after `db:start`, Auth may send its first email with the English default text, because it loads our templates before the gateway listens. `auth:smoke` then fails at step 4; run it again. Local only.

2. **Database: migrations and tests on the empty remote.**
   - `npx supabase migration list --remote` lists 23 local migrations and none remote.
   - `npx supabase db push --remote --dry-run`, then `npx supabase db push --remote`.
     - **Never `--include-seed`.**
     - It asks for the database password, or reads `SUPABASE_DB_PASSWORD` from the shell.
   - ✅ **Pushed (2026-12-11)** by the user: 23 migrations. Compared with the local database (read-only): the same functions and grants, 28 tables, views and sequences, 60 policies and 34 triggers, all owned by `postgres`; RLS on every table.
   - **`test db --remote` needs the database password** (Dashboard → Database settings):
     ```sh
     read -rs SUPABASE_DB_PASSWORD && export SUPABASE_DB_PASSWORD
     npx supabase test db --remote
     unset SUPABASE_DB_PASSWORD
     ```
     - All **461** pass on the empty database. The tests roll back, and pgTAP is removed afterwards.
     - **Without the password, every file fails** with `function plan(integer) does not exist`. The CLI (3.5.0) then connects as a temporary role, `cli_login_postgres`, which has no `search_path`, so it can't find pgTAP in `extensions`. `db push` isn't affected.
     - **The hosted project has one extra function,** `public.rls_auto_enable()`: Supabase's "automatic RLS" option, run by the event trigger `ensure_rls`. It failed two tests in `010_grants` (no `PUBLIC` execute, no `SECURITY DEFINER` in `public`); they now leave out event-trigger functions, whose body never runs when they're called directly (checked).
   - ✅ **Tested (2026-12-11):** `test db --remote` passes, run by the user.
   - ✅ **Advisors (2026-12-11, before the import):** nothing to fix.
     - **Security, 2 warnings:** `anon` and `authenticated` may execute `rls_auto_enable()`, Supabase's own event-trigger function (above). Calling it directly never runs its body.
     - **Security, 1 info:** `private.rate_limit` has RLS and no policies. Intended: only `service_role` uses it.
     - **Performance, 15 infos:** unused indexes, because the database is empty. They cover foreign keys, the order and post lists and the audit log. Look again after a few weeks of use.
     - **Health:** clean.
   - **Types:** `npm run db:types` from the local stack still matches. The remote has the same migrations, so nothing changes.

3. **Import (phase 6) into the remote project.**
   - **The source (decided by the user, 2026-12-11): the local database's dump,** as in phase 6. The options were:
     - **a fresh dump of the local Nest database** (as in phase 6)
     - **or one of production**, if the live site's current content and customers are wanted
     - Either way, the file goes in `scripts/import/data/` (I1). It holds personal data: never commit or paste it.
   - **`scripts/import/.env.remote`:**
     - `TARGET_DATABASE_URL`: the **session pooler** string (Dashboard → Connect), ending in `?sslmode=verify-full&sslrootcert=scripts/import/data/prod-ca-2021.crt`. Free projects' direct host is IPv6-only.
     - **The certificate:** Dashboard → Database settings → SSL configuration; save it in `scripts/import/data/` (git-ignored). The import refuses to start without it.
     - `SUPABASE_URL`: `https://tgwshauhfpvkeunwxfty.supabase.co`
     - `SUPABASE_SECRET_KEY`: a **new** secret key named `import` (Dashboard → API Keys); delete it in step 9
     - `SUPABASE_PUBLISHABLE_KEY`: for the anon checks
   - **Run it:**
     - `npm run import:source:up`
     - `npm run import:remote -- --dry-run`: no failures; S14's v7 user ids are accepted (otherwise use the remap fallback)
     - `npm run import:remote`: every check passes
     - `npm run import:source:down`
   - **Then:**
     - **Your admin account** is the imported one, with your old password. The seed's accounts don't exist remotely.
     - **The audit log** starts with the import's rows, without an actor.
   - ✅ **Done (2026-12-11)**, run by the user from the 1 December dump of the local database: 5 users, 79 files and 270 rows, all checks passed. Auth accepted the v7 user ids, so S14's remap isn't needed.

4. **Edge Function.**
   - `npx supabase functions deploy admin-users`. `verify_jwt = true` comes from `config.toml`.
   - Run `MCP list_edge_functions`: it should list `admin-users`, active.
   - A `POST` without a token → 401. The full check comes from the admin (step 8).
   - ✅ **Done (2026-12-11):** version 1, active, `verify_jwt` on. `remote:check` now passes 10 of 11; the captcha waits for step 7.

5. **Keys and accounts (new ones only, I3):**
   - **Supabase:** a secret key named `vercel-site` (Dashboard → API Keys), for the site's `SUPABASE_SECRET_KEY`. The publishable key is the default one.
   - **Cloudflare Turnstile:** a widget (managed mode) with the hostnames `<site>.vercel.app` and `<admin>.vercel.app`. Not `localhost` (Cloudflare's docs advise against it in production; local development uses the test keys), and never `vercel.app` itself: a hostname covers all its subdomains.
     - Vercel domains come from the project names, so check the names are free in step 6, then add them here.
     - One widget serves both apps. Its site key is public; its secret goes into Vercel and the Supabase captcha (step 7), and nowhere else.
   - **Resend** (S15 addendum, option (a)):
     - an account with your own address, and an API key with "sending access"
     - `MAIL_FROM=onboarding@resend.dev`; `MAIL_NOTIFY_TO` = the account's address
   - **`CRON_SECRET`:** `openssl rand -hex 32`.
   - **Keep everything in a password manager,** never in `info/` or a tracked file.

6. **Vercel projects** (Add New → Project → import `kozyr-dev/simplefood-supabase`):
   - **Node:** `engines.node` is `24.x` in both `package.json` files. It overrides the project setting, whose default may be newer.
   - **Deploy only from Git.** Never `vercel deploy` from this folder: the CLI uploads the working tree, and `frontend/.env` belongs to the original project (I3).
   - **The site:**
     - **Project:** `simplefood-supabase` (or any free name), Root Directory `frontend`, framework Next.js, Node.js **24.x**
     - **Production env:**
       - `NEXT_PUBLIC_SUPABASE_URL` = `https://tgwshauhfpvkeunwxfty.supabase.co`
       - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (the `vercel-site` key)
       - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`
       - `CRON_SECRET`
       - `MAIL_ENABLED=true`, `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=resend`, `SMTP_PASSWORD` (the Resend API key)
       - `MAIL_FROM=onboarding@resend.dev`, `MAIL_NOTIFY_TO`, `MAIL_CUSTOMER_COPIES=false`
     - Mark the server-only ones **Sensitive**.
     - Don't set `MAILPIT_URL` / `MAILPIT_SMTP_PORT`: they're for the local smoke tests only.
   - **The admin:**
     - **Project:** `simplefood-supabase-admin`, Root Directory `admin`, framework Vite (build `npm run build`, output `dist`), Node.js **24.x**
     - **Production env:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `VITE_SITE_URL=https://<site>.vercel.app`
     - All of them are public; nothing secret goes into `VITE_*`.
   - **After the first deploys:**
     - note both production domains
     - make sure the Turnstile hostnames match them
     - **Deployment Protection** (Hobby default) guards preview and per-deployment URLs only; the production domains are public
   - **Cron:** Settings → Cron Jobs lists `/api/keep-alive` daily at 06:00 UTC. "Run" it once; the logs show 204.
   - **Check the skip:** a commit that touches only `docs/` deploys neither project, and neither does a push to another branch (both show as Canceled).

7. **Auth settings on the remote project.**
   - Put the real site domain into `[remotes.production.auth]` (step 1) and commit.
   - Read the real Turnstile secret into the shell without echoing it or keeping it in history:
     ```sh
     read -rs PRODUCTION_AUTH_CAPTCHA_SECRET && export PRODUCTION_AUTH_CAPTCHA_SECRET
     ```
   - The same way, read a Resend API key (sending access, its own key named `supabase-auth`) into `PRODUCTION_AUTH_SMTP_PASSWORD` (S15 addendum 2).
   - `npx supabase config diff`. Read every line:
     - expected `update`s: `site_url`, the redirect URLs, `jwt_expiry` 900, the password and email settings, the hook (`pg-functions://postgres/private/custom_access_token_hook`, which exists since step 2), the templates and subjects, the notifications
     - anything under "unmanaged" is set by hand in the Dashboard (Authentication → Emails / URL configuration)
     - `auth.email.smtp` (Resend) and `auth.rate_limit.email_sent` 30 (S15 addendum 2)
     - the masked note lists the captcha secret and the SMTP password. It looks the same when a variable is **unset**, so check both first: `[ -n "$PRODUCTION_AUTH_CAPTCHA_SECRET" ] && [ -n "$PRODUCTION_AUTH_SMTP_PASSWORD" ] && echo set`
     - on 2026-12-11 it listed 29 changes, all in `auth`; nothing under `db` or `storage` should appear
   - `npx supabase config push`, then `unset PRODUCTION_AUTH_CAPTCHA_SECRET PRODUCTION_AUTH_SMTP_PASSWORD`.
   - **Check:**
     - **Dashboard → Authentication:** Site URL, the hook enabled, Turnstile on, Confirm email on, minimum password length 8
     - **`npm run remote:check`:** its captcha check passes only with a working real secret. It says whether the captcha is off, has the test secret, or has a missing or wrong one; if so, push again with the variable set.
   - **Email budget:** 30 an hour, and only to the Resend account's own address. Use that address for step 8's sign-up and reset tests.

8. **Checks on the live URLs.**
   - **`npm run remote:check`:** every probe passes.
   - **Site (browser, console open):**
     - the homepage, the catalog, a product, the blog, a content page with the imported images (served through `/_next/image`)
     - **as a guest:** place an order. The success page shows it, and the shop inbox gets the Resend email.
     - **signed in as your imported account** (its old password): place an order, then see it under "My orders"
     - **sign-up with your Resend account's address:**
       - the Ukrainian email arrives
       - its link goes to `https://<site>.vercel.app/auth/confirm…`, never a supabase.co link
       - it ends signed in on `/account`
       - afterwards, keep it as a test customer, or delete it in the Supabase dashboard (Authentication → Users)
     - **password reset** for the same address: the link opens `/reset-password`, and the new password works
     - **the contact form:** 204, and the shop email arrives
     - **no console errors or hydration warnings** anywhere
   - **Admin (browser, console open):**
     - sign in with the real Turnstile widget
     - **no CSP violations in the console** while signing in, editing, uploading an image (the `blob:` preview) and showing Storage images
     - the dashboard counts; edit a product and see it on the site
     - an order to processing
     - **upload a real phone photo** (phase 8 left this to you): it's upright, ≤ 2560 px, and has no GPS
     - **Accounts:**
       - on **your own** account, "Block" is refused with `OWN_ACCOUNT` (the function is deployed and checks its caller)
       - "Email a password-reset link" works on the test account from the sign-up check
     - the audit log names you for these edits
   - **The original:**
     - `simplefood.kozyr.info` and its admin still work as before
     - nothing in this phase touched them (I1–I4)
   - **Clean up the test data:**
     - mark the test orders `declined` (they can't be deleted from the admin)
     - mark the test message handled

9. **Housekeeping.**
   - **Delete the dump** from `scripts/import/data/` (phase 6) and the `import` secret key (Dashboard → API Keys).
   - **Keep-alive:** over the next week, check that the cron runs daily (Vercel logs) and the project isn't marked inactive (Supabase dashboard).
   - **Record the Done block here:**
     - both URLs
     - the CLI version
     - the advisors' result
     - anything set by hand in the Dashboard (so it can be redone)
     - the deviations
   - **Later changes:**
     - **migrations:** locally first (`db:reset`, `db:test`), then `db push --remote`
     - **auth settings:** `config diff` then `config push`, with **both** production variables set (`PRODUCTION_AUTH_CAPTCHA_SECRET`, `PRODUCTION_AUTH_SMTP_PASSWORD`); then `remote:check`
     - **the function:** `functions deploy`
     - Vercel redeploys on push.

10. **Done when:**
    - both apps run on their Vercel domains, against the remote project
    - `test db --remote` passed (461), and the advisors show nothing unexplained
    - `remote:check` passes, and every browser check in step 8 is done
    - the keep-alive cron has run
    - the dump and the `import` key are deleted
    - the original site still works unchanged (S17)

- ✅ **Done (2026-12-11)**, deployed and checked by the user; Claude implemented step 1 and the fixes below, and ran the remote checks.
  - **URLs:**
    - site: https://simplefood-supabase.vercel.app
    - admin: https://simplefood-supabase-vwok.vercel.app (Vercel added the suffix; `simplefood-supabase-admin` wasn't used)
    - Supabase: project `tgwshauhfpvkeunwxfty`, eu-west-1, Free plan; Vercel functions in `dub1`
  - **Versions:** Supabase CLI 3.5.0 (3.6.0 is out); Node 24.x on Vercel.
  - **Checks:**
    - `test db --remote` passed (461)
    - `remote:check` 19/19
    - every browser check in step 8 passed (user), including a real phone photo, sign-up and reset through Resend, the cron run once and the original site unchanged
  - **Advisors after the auth push:**
    - security: `rls_auto_enable()` × 2 (Supabase's own event-trigger function, above), `private.rate_limit` without policies (intended), **leaked password protection off** (Pro plan and above, per the Supabase docs) and **too few MFA options** (TOTP off on purpose: the site has no MFA)
    - performance: 12 unused indexes (a new project; look again in a few weeks)
    - health: clean
  - **Set by hand outside the repo (redo these on a new project):**
    - **Vercel:** both projects, their env vars (step 6) and the domains
    - **Cloudflare:** the Turnstile widget, hostnames `simplefood-supabase.vercel.app` and `simplefood-supabase-vwok.vercel.app`
    - **Resend:** two sending-only API keys, one for the site's `SMTP_PASSWORD` and `supabase-auth` for Auth
    - **Supabase:** the `vercel-site` secret key, and the **captcha secret, re-entered in the Dashboard** (Authentication → Attack Protection) after the push sent a wrong value. Everything else in Auth comes from `config push`; `config diff` showed 0 differences afterwards.
  - **Deviations:**
    - **The skip rule (`0d549a8`):** `[ "$VERCEL_ENV" != "production" ]` cancelled the first deploys of both projects, which never got `VERCEL_ENV`. It is now `[ "$VERCEL_ENV" = "preview" ]`: when unsure, it builds. Confirmed: a docs-only commit (`214b941`) showed "Canceled by Ignored Build Step" in both.
    - **Auth emails through Resend (S15 addendum 2, `214b941`):** the Free plan refuses custom templates with the built-in mailer.
    - **`TURNSTILE_SECRET`** was missing from the site's first deploy: `/api/orders` and `/api/contact` answered 500 until it was set and redeployed.
    - **Manual redeploys** need "Use project's Ignore Build Step" unticked, or the unchanged commit is skipped.
  - **Cleanup:** the dump, the CA certificate and `scripts/import/.env.remote` deleted on 2026-12-11; the staging import container was removed after the import.
  - **Still open:**
    - **the user:** delete the `import` secret key (Dashboard → API Keys)
    - **the user:** a week of keep-alive: one run a day in Vercel's logs, and the project not marked inactive
    - **optional:** the three `npm audit --omit=dev` advisories found before the deploy (`immutable` and `baseline-browser-mapping` through Next's build tools, `dompurify` through react-admin's rich text input), all transitive with fixes available
  - **`api/` removed (2026-12-11, by the user), after a check that nothing depends on it:**
    - the site, the admin, CI, the tests and both deploys never used it; they only name `api/src/...` files in "ported from" comments, like the migrations and this plan
    - it was a real folder inside this copy, not a link, and no container ran from it. The original Nest project is elsewhere and keeps its own copy (S17).
    - **its 359 tracked files** stay readable in git history, e.g. `git show 7504f27:api/src/orders/services/pricing.ts`
    - **untracked, gone for good:**
      - `api/.env`: a copy of the original's secrets (I3)
      - `api/uploads/`: 220 images, already in Storage
      - `node_modules`, `dist`, `coverage`: can be recreated
    - **it also ends the I2 risk:** no `docker compose` in `api/` can start the original's containers
    - `.gitignore` no longer lists `api/uploads/`
    - **a later import** needs `--uploads <folder>`, since the default is still `api/uploads`

## Verification (whole project)

- **Database:** `supabase test db` (pgTAP) covering every RLS row, `place_order`, the status trigger, `get_page` and the section schema checks, in CI on every push.
- **Site:** `npm test` (Jest: mappers, route handlers, sanitize), `npm run typecheck`, lint, and the phase 7 browser run.
- **Admin:** Vitest, typecheck, and the phase 8 editor/admin run.
- **Import:** count assertions and spot checks (phase 6); an imported password signs in.
- **Security:** with only the publishable key (curl against PostgREST), as anon and as a customer, try the following. Every one must fail:
  - list orders and profiles
  - update your own `role`
  - call `place_order`
  - upload to `media`
  - read a draft page
