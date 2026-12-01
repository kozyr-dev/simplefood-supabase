-- Roles in the JWT (S9). Supabase Auth calls the access-token hook every
-- time it issues an access token (sign-in, refresh) and puts what it
-- returns into the JWT; RLS policies read it back with auth.jwt().
--
-- The role lives in public.profiles.role only. Never take a role from
-- user_metadata (raw_user_meta_data): users can edit it themselves with
-- updateUser({ data }). The claim is "user_role", because "role" is the
-- Postgres role (authenticated).
--
-- A role change applies at the user's next token refresh (jwt_expiry =
-- 900 s, so within 15 minutes).

-- Adds "user_role" (the profile's role, or JSON null without a profile) to
-- the claims and keeps every other claim. In `private`, so PostgREST never
-- exposes it. SECURITY DEFINER: it runs as the owner of public.profiles,
-- which RLS doesn't filter, so profiles needs no policy for
-- supabase_auth_admin. It must never raise: an error here fails every
-- sign-in and refresh.
create function private.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.user_role;
begin
  select p.role into v_role
  from public.profiles as p
  where p.id = (event ->> 'user_id')::uuid;

  return jsonb_set(
    event,
    '{claims,user_role}',
    coalesce(to_jsonb(v_role), 'null'::jsonb)
  );
end;
$$;

comment on function private.custom_access_token_hook(jsonb) is
  'Supabase Auth "Custom Access Token" hook: copies profiles.role into the JWT as "user_role". Enabled in supabase/config.toml ([auth.hook.custom_access_token]).';

-- Only Supabase Auth may call it. Functions are executable by PUBLIC by
-- default, and Supabase also grants anon and authenticated on new ones.
grant usage on schema private to supabase_auth_admin;
revoke execute on function private.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- Role checks for the RLS policies (phase 3)
-- ---------------------------------------------------------------------------
-- They read the JWT only, never a table, so they need no definer rights.
-- In `public`, because policies run as anon and authenticated, which have no
-- usage on `private`. Called as an RPC, they only tell callers their own
-- role. In policies, write `(select public.is_staff())`: Postgres then
-- evaluates it once per statement, not once per row.

create function public.has_role(r public.user_role)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'user_role', '') = r::text;
$$;

comment on function public.has_role(public.user_role) is
  'True when the caller''s JWT carries this user_role (set by the access-token hook). False for anon.';

create function public.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'user_role', '') in ('editor', 'admin');
$$;

comment on function public.is_staff() is
  'True for editors and admins (the JWT''s user_role).';
