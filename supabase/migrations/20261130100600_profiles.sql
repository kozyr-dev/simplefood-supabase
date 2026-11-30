-- Profiles: the app's data about each account. Supabase Auth (auth.users)
-- owns the email, password, confirmation and bans; this table replaces the
-- rest of app_user from api/src/database/migrations/1793291621423-AddUsersAndRefreshTokens.ts,
-- 1793993843990-AddAccountTokens.ts and 1794853284240-UserNameNotUnique.ts.
-- refresh_token and account_token are gone: Auth handles sessions and the
-- email links.
create type public.user_role as enum ('customer', 'editor', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name varchar(100) not null,
  phone varchar(30),
  address varchar(500),
  role public.user_role not null default 'customer',
  -- Copies of auth.users columns, kept in sync by the triggers below, so the
  -- admin can list accounts without access to the auth schema.
  email text,
  email_confirmed_at timestamptz,
  banned_until timestamptz,
  -- Not unique (F6): two customers may share a name. Any characters but
  -- control ones.
  constraint "CHK_profiles_name" check (
    char_length(name) between 2 and 100
    and name !~ '[[:cntrl:]]'
  ),
  -- PHONE_PATTERN from api/src/users/dto/user-fields.dto.ts (customers edit
  -- their own profile directly, so the database checks it).
  constraint "CHK_profiles_phone" check (phone is null or phone ~ '^\+?[0-9[:space:]()-]{7,20}$')
);

comment on table public.profiles is 'One row per auth.users row, created by private.handle_new_user().';
comment on column public.profiles.role is 'Copied into the JWT as "user_role" by the access-token hook (phase 2).';
comment on column public.profiles.email is 'Read-only copy of auth.users.email.';
comment on column public.profiles.email_confirmed_at is 'Read-only copy of auth.users.email_confirmed_at.';
comment on column public.profiles.banned_until is 'Read-only copy of auth.users.banned_until; a blocked account (S9).';

create trigger set_updated_at
  before update on public.profiles
  for each row execute function extensions.moddatetime(updated_at);

alter table public.profiles enable row level security;

-- A profile for every new account. The name comes from sign-up metadata
-- (supabase.auth.signUp({ options: { data: { name } } })); if it's missing
-- or too short, the email's local part, then a generic name, so a sign-up
-- never fails on the name check.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''), '[[:cntrl:]]', '', 'g')), 100);
begin
  if char_length(v_name) < 2 then
    v_name := left(regexp_replace(split_part(coalesce(new.email, ''), '@', 1), '[[:cntrl:]]', '', 'g'), 100);
  end if;
  if char_length(v_name) < 2 then
    v_name := 'Користувач';
  end if;

  insert into public.profiles (id, name, email, email_confirmed_at, banned_until)
  values (new.id, v_name, new.email, new.email_confirmed_at, new.banned_until);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keeps the copied columns current (email change confirmed, email
-- confirmed, ban or unban).
create function private.sync_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = new.email,
      email_confirmed_at = new.email_confirmed_at,
      banned_until = new.banned_until
  where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email, email_confirmed_at, banned_until on auth.users
  for each row
  when (
    old.email is distinct from new.email
    or old.email_confirmed_at is distinct from new.email_confirmed_at
    or old.banned_until is distinct from new.banned_until
  )
  execute function private.sync_profile_from_auth();
