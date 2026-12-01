-- Phase 3: RLS for profiles, and role changes through an RPC.
--
-- Everyone reads and edits their own profile (name, phone, address: the
-- column grants); staff read every profile (the admin's users screen).
-- Profiles are created by private.handle_new_user() and deleted with their
-- auth.users row, so there are no insert or delete policies.

create policy "own or staff read" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));

create policy "own update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Changes an account's role: admins only. A column grant can't do this
-- (customers and admins are the same Postgres role, `authenticated`), so the
-- role column isn't granted at all and this function, SECURITY DEFINER,
-- writes it. A port of AdminUsersService.update (api/src/auth/services/
-- admin-users.service.ts), with one difference:
--   - not on your own account (OWN_ACCOUNT), as in Nest
--   - the caller must be an admin in the JWT *and*, right now, an active
--     (not banned) admin in profiles. Nest trusted the access token, so a
--     demoted or blocked admin kept this power until it expired (15 min).
--   - never leaving the shop without an active admin (Nest's LAST_ADMIN)
--     holds by construction: the caller is an active admin and isn't the
--     target. Every admin row is locked (in id order) before the caller is
--     checked, so of two admins demoting each other at once, the second
--     waits, then finds it's no longer an admin: FORBIDDEN.
-- Errors: message = a code, detail = the sentence, so the admin can map
-- error.message. The change applies at the user's next token refresh
-- (<= 15 min, S9).
create function public.set_user_role(p_user_id uuid, p_role public.user_role)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.profiles;
begin
  -- The token first: non-admins stop here, without locking anything.
  if not public.has_role('admin') then
    raise exception 'FORBIDDEN'
      using errcode = 'insufficient_privilege', detail = 'Only admins can change roles';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'OWN_ACCOUNT'
      using detail = 'Ask another admin to change your own account';
  end if;

  perform 1 from public.profiles where role = 'admin' order by id for update;

  -- Then the database, after the lock: the token may be up to 15 min old.
  if not exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and (banned_until is null or banned_until <= now())
  ) then
    raise exception 'FORBIDDEN'
      using errcode = 'insufficient_privilege', detail = 'Only admins can change roles';
  end if;

  update public.profiles set role = p_role where id = p_user_id
  returning * into v_target;
  if not found then
    raise exception 'NOT_FOUND'
      using errcode = 'no_data_found', detail = 'User not found';
  end if;
  return v_target;
end;
$$;

comment on function public.set_user_role(uuid, public.user_role) is
  'Admins only (checked in the JWT and in profiles): changes another account''s role. Applies at the user''s next token refresh.';

-- New functions start closed (20261201100000_grants.sql); the admin check
-- is inside.
grant execute on function public.set_user_role(uuid, public.user_role) to authenticated;
