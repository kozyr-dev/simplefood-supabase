-- Phase 2: the access-token hook (profiles.role → the JWT's "user_role"),
-- who may call it, and the role checks the RLS policies use.
begin;
select plan(19);

insert into auth.users (id, email, raw_user_meta_data)
values ('50000000-0000-4000-8000-000000000001', 'hook@example.com', '{"name": "Хук"}');

-- What Supabase Auth sends: the user id and the claims it's about to sign.
create function pg_temp.hook_event(p_user_id uuid)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'user_id', p_user_id,
    'authentication_method', 'password',
    'claims', jsonb_build_object(
      'sub', p_user_id,
      'role', 'authenticated',
      'aud', 'authenticated',
      'email', 'hook@example.com',
      'session_id', 'a1b2c3'
    )
  );
$$;

-- The hook ------------------------------------------------------------------

select is(
  private.custom_access_token_hook(pg_temp.hook_event('50000000-0000-4000-8000-000000000001')) #>> '{claims,user_role}',
  'customer',
  'a new account gets user_role "customer"'
);

update public.profiles set role = 'editor' where id = '50000000-0000-4000-8000-000000000001';
select is(
  private.custom_access_token_hook(pg_temp.hook_event('50000000-0000-4000-8000-000000000001')) #>> '{claims,user_role}',
  'editor',
  'a role change shows in the next token'
);

select is(
  (private.custom_access_token_hook(pg_temp.hook_event('50000000-0000-4000-8000-000000000001')) -> 'claims')
    - 'user_role',
  pg_temp.hook_event('50000000-0000-4000-8000-000000000001') -> 'claims',
  'every other claim is kept as it came'
);

select is(
  private.custom_access_token_hook(pg_temp.hook_event('50000000-0000-4000-8000-000000000001')) - 'claims',
  pg_temp.hook_event('50000000-0000-4000-8000-000000000001') - 'claims',
  'the rest of the event is returned unchanged'
);

select is(
  private.custom_access_token_hook(pg_temp.hook_event('50000000-0000-4000-8000-0000000000ff')) #> '{claims,user_role}',
  'null'::jsonb,
  'no profile: user_role is JSON null, and the hook doesn''t fail'
);

-- Who may call it -------------------------------------------------------------

select ok(
  has_function_privilege('supabase_auth_admin', 'private.custom_access_token_hook(jsonb)', 'execute'),
  'supabase_auth_admin can execute the hook'
);
select ok(
  not has_function_privilege('anon', 'private.custom_access_token_hook(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'private.custom_access_token_hook(jsonb)', 'execute'),
  'anon and authenticated can''t execute the hook'
);
select ok(
  not exists (
    select 1
    from information_schema.routine_privileges
    where routine_schema = 'private'
      and routine_name = 'custom_access_token_hook'
      and grantee = 'PUBLIC'
  ),
  'PUBLIC has no execute grant on the hook'
);
-- Since phase 4, authenticated may reach schema private for exactly one
-- function (private.set_user_role, behind public.set_user_role); anon not
-- at all.
select ok(
  not has_schema_privilege('anon', 'private', 'usage'),
  'anon has no usage on schema private'
);
select is(
  array(
    select p.oid::regprocedure::text
    from pg_proc as p
    where p.pronamespace = 'private'::regnamespace
      and has_function_privilege('authenticated', p.oid, 'execute')
  ),
  array['private.set_user_role(uuid,user_role)'],
  'authenticated can execute only private.set_user_role in schema private'
);

-- Supabase Auth runs it as supabase_auth_admin, which has no rights on
-- public.profiles; tests can't switch to that role. The hook works because
-- it's SECURITY DEFINER, owned by the table's owner (whom RLS doesn't
-- filter). The real sign-ins (scripts/auth-smoke.mjs) prove the rest.
select ok(
  (select p.prosecdef and p.proowner = c.relowner
   from pg_proc as p, pg_class as c
   where p.oid = 'private.custom_access_token_hook(jsonb)'::regprocedure
     and c.oid = 'public.profiles'::regclass),
  'the hook is security definer and owned by the owner of profiles'
);

-- Role checks (RLS helpers) -----------------------------------------------------

create function pg_temp.as_claims(claims text)
returns void
language sql
as $$
  select set_config('request.jwt.claims', claims, true);
$$;
-- Functions start closed (20261201100000_grants.sql), pg_temp ones too.
grant execute on function pg_temp.as_claims(text) to anon, authenticated;

set local role authenticated;

select pg_temp.as_claims('{"role": "authenticated", "user_role": "admin"}');
select ok(public.has_role('admin') and not public.has_role('editor'), 'admin: has_role(admin) only');
select ok(public.is_staff(), 'admin: is_staff()');

select pg_temp.as_claims('{"role": "authenticated", "user_role": "editor"}');
select ok(public.has_role('editor') and not public.has_role('admin'), 'editor: has_role(editor) only');
select ok(public.is_staff(), 'editor: is_staff()');

select pg_temp.as_claims('{"role": "authenticated", "user_role": "customer"}');
select ok(public.has_role('customer') and not public.is_staff(), 'customer: has_role(customer), not staff');

select pg_temp.as_claims('{"role": "authenticated", "user_role": null}');
select ok(not public.is_staff() and not public.has_role('customer'), 'user_role null: no role at all');

reset role;
set local role anon;

select pg_temp.as_claims('{"role": "anon"}');
select ok(
  not public.is_staff() and not public.has_role('customer') and not public.has_role('admin'),
  'anon: no role'
);

-- user_metadata is user-editable: a role there must count for nothing.
select pg_temp.as_claims('{"role": "authenticated", "user_metadata": {"user_role": "admin"}}');
select ok(not public.has_role('admin'), 'a role in user_metadata is ignored');

reset role;

select * from finish();
rollback;
