-- Phase 4, step 0: no SECURITY DEFINER function in an exposed schema.
--
-- Supabase's docs: "A security definer function in an exposed schema is
-- callable over the Data API with the creator's privileges. Never create one
-- in a schema listed under Exposed schemas." public.set_user_role (phase 3)
-- was one: it checked its caller, but the rule is simpler to keep without
-- exceptions. Its body moves to private (not exposed: PostgREST serves only
-- public), unchanged; public.set_user_role becomes a SECURITY INVOKER
-- wrapper with the same signature, so callers and the generated types stay
-- the same.

-- The phase 1-2 functions in private predate the closed defaults
-- (20261201100000_grants.sql) and are still executable by PUBLIC. Close
-- them: triggers fire without the caller's execute right, and the auth hook
-- keeps its explicit grant to supabase_auth_admin.
revoke execute on all functions in schema private from public;

create function private.set_user_role(p_user_id uuid, p_role public.user_role)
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

comment on function private.set_user_role(uuid, public.user_role) is
  'The body of public.set_user_role (SECURITY DEFINER, so it may write profiles.role). Admins only, checked in the JWT and in profiles.';

-- authenticated may reach exactly this function in private.
grant usage on schema private to authenticated;
grant execute on function private.set_user_role(uuid, public.user_role) to authenticated;

create or replace function public.set_user_role(p_user_id uuid, p_role public.user_role)
returns public.profiles
language sql
security invoker
set search_path = ''
as $$
  select * from private.set_user_role(p_user_id, p_role);
$$;

comment on function public.set_user_role(uuid, public.user_role) is
  'Admins only (checked in the JWT and in profiles): changes another account''s role. Applies at the user''s next token refresh. The work is done by private.set_user_role.';
