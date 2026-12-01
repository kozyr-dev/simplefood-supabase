-- Phase 3, layer 1: which operations and columns the API roles may use.
-- RLS policies (the next migrations) then decide which rows. A request
-- needs both.
--
-- Supabase's defaults grant anon and authenticated every privilege on new
-- public tables (TRUNCATE, REFERENCES and TRIGGER included; TRUNCATE
-- ignores RLS) and execute on every new function. Start from nothing and
-- grant exactly what the access matrix in docs/supabase-migration-plan.md
-- needs. service_role keeps everything and bypasses RLS.
--
-- Postgres sees only two roles: anon and authenticated. Customers, editors
-- and admins are all `authenticated`; only the policies tell them apart
-- (public.has_role / public.is_staff on the JWT's user_role).

revoke all on all tables in schema public from anon, authenticated;

-- Tables and functions that later migrations create (as postgres) start
-- closed: each migration grants what it needs, explicitly.
-- - anon and authenticated get their defaults from Supabase's per-schema
--   default privileges, revoked per schema.
-- - "PUBLIC may execute every function" is Postgres's global default, and a
--   per-schema `revoke` can't remove a global default: it's revoked
--   globally, for every schema postgres creates functions in.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- Public content: everyone reads (rows filtered by the policies), staff write.
grant select on
  public.menu, public.menu_item,
  public.product_category, public.product, public.product_to_category,
  public.blog_category, public.blog_post, public.blog_post_to_category,
  public.page, public.page_section,
  public.media,
  public.site_settings
to anon, authenticated;

grant insert, update, delete on
  public.menu, public.menu_item,
  public.product_category, public.product, public.product_to_category,
  public.blog_category, public.blog_post, public.blog_post_to_category,
  public.page, public.page_section,
  public.media
to authenticated;

-- One row (CHK_site_settings_single_row): staff create it once, then edit
-- it. Never deleted.
grant insert, update on public.site_settings to authenticated;

-- Accounts: everyone edits only their own personal fields. role changes go
-- through public.set_user_role(); email, email_confirmed_at and
-- banned_until are copies kept by triggers on auth.users.
grant select on public.profiles to authenticated;
grant update (name, phone, address) on public.profiles to authenticated;

-- Orders: created by place_order (phase 4, service_role only); staff move
-- the status (the transition trigger comes in phase 4).
grant select on public.customer_order, public.order_item to authenticated;
grant update (status) on public.customer_order to authenticated;

-- Contact messages: created by submit_contact (phase 4, service_role only).
grant select, delete on public.contact_submission to authenticated;
grant update (handled_at) on public.contact_submission to authenticated;
