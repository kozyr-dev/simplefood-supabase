-- Phase 3: profiles. Everyone reads and edits their own (name, phone,
-- address); staff read all; roles change only through set_user_role, by an
-- admin who is still an active admin, never on their own account.
begin;
select plan(25);

create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
end $$;
create function pg_temp.as_user(p_id uuid, p_role text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated', 'user_role', p_role)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.affected(p_sql text) returns integer language plpgsql as $$
declare
  n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.affected(text)
  to anon, authenticated;

-- Fixtures: customers A and B, an editor, two admins.
insert into auth.users (id, email, raw_user_meta_data) values
  ('63000000-0000-4000-8000-00000000000a', 'rls-a@example.com', '{"name": "Customer A"}'),
  ('63000000-0000-4000-8000-00000000000b', 'rls-b@example.com', '{"name": "Customer B"}'),
  ('63000000-0000-4000-8000-0000000000e1', 'rls-editor@example.com', '{"name": "Editor"}'),
  ('63000000-0000-4000-8000-0000000000a1', 'rls-admin1@example.com', '{"name": "Admin One"}'),
  ('63000000-0000-4000-8000-0000000000a2', 'rls-admin2@example.com', '{"name": "Admin Two"}');
update public.profiles set role = 'editor' where id = '63000000-0000-4000-8000-0000000000e1';
update public.profiles set role = 'admin'
where id in ('63000000-0000-4000-8000-0000000000a1', '63000000-0000-4000-8000-0000000000a2');

create function pg_temp.fixture_count() returns integer language sql as $$
  select count(*)::int from public.profiles where id::text like '63000000-%';
$$;
grant execute on function pg_temp.fixture_count() to anon, authenticated;

-- Reading -----------------------------------------------------------------------

select pg_temp.as_anon();
select throws_ok(
  $$select * from public.profiles$$,
  '42501', 'permission denied for table profiles',
  'anon: no access at all'
);

select pg_temp.as_user('63000000-0000-4000-8000-00000000000a', 'customer');
select is(
  array(select id from public.profiles where id::text like '63000000-%'),
  array['63000000-0000-4000-8000-00000000000a']::uuid[],
  'customer A: sees only their own profile'
);

select pg_temp.as_user('63000000-0000-4000-8000-0000000000e1', 'editor');
select is(pg_temp.fixture_count(), 5, 'editor: sees every profile');

select pg_temp.as_user('63000000-0000-4000-8000-0000000000a1', 'admin');
select is(pg_temp.fixture_count(), 5, 'admin: sees every profile');

-- Own profile ----------------------------------------------------------------

select pg_temp.as_user('63000000-0000-4000-8000-00000000000a', 'customer');
select is(
  pg_temp.affected($$update public.profiles set name = 'Customer A2', phone = '+380671112233', address = 'Kyiv'
                     where id = '63000000-0000-4000-8000-00000000000a'$$),
  1,
  'customer A: updates their own name, phone and address'
);
select is(
  pg_temp.affected($$update public.profiles set name = 'Hacked' where id = '63000000-0000-4000-8000-00000000000b'$$),
  0,
  'customer A: B''s profile is untouched (0 rows)'
);
select throws_ok(
  $$update public.profiles set role = 'admin' where id = '63000000-0000-4000-8000-00000000000a'$$,
  '42501', 'permission denied for table profiles',
  'customer A: can''t change their own role (no column grant)'
);
select throws_ok(
  $$update public.profiles set email = 'x@example.com' where id = '63000000-0000-4000-8000-00000000000a'$$,
  '42501', 'permission denied for table profiles',
  'customer A: can''t change the email copy'
);
select throws_ok(
  $$update public.profiles set banned_until = null where id = '63000000-0000-4000-8000-00000000000a'$$,
  '42501', 'permission denied for table profiles',
  'customer A: can''t lift a ban'
);
select throws_ok(
  $$update public.profiles set id = '63000000-0000-4000-8000-0000000000ff' where id = '63000000-0000-4000-8000-00000000000a'$$,
  '42501', 'permission denied for table profiles',
  'customer A: can''t change their id'
);
select throws_ok(
  $$insert into public.profiles (id, name) values ('63000000-0000-4000-8000-0000000000ff', 'Fake')$$,
  '42501', 'permission denied for table profiles',
  'nobody inserts profiles (handle_new_user does)'
);
select throws_ok(
  $$delete from public.profiles where id = '63000000-0000-4000-8000-00000000000a'$$,
  '42501', 'permission denied for table profiles',
  'nobody deletes profiles (deleting the auth user cascades)'
);

select pg_temp.as_user('63000000-0000-4000-8000-0000000000e1', 'editor');
select is(
  pg_temp.affected($$update public.profiles set name = 'Edited' where id = '63000000-0000-4000-8000-00000000000a'$$),
  0,
  'editor: can''t edit someone else''s personal fields'
);
select pg_temp.as_user('63000000-0000-4000-8000-0000000000a1', 'admin');
select is(
  pg_temp.affected($$update public.profiles set name = 'Edited' where id = '63000000-0000-4000-8000-00000000000a'$$),
  0,
  'admin: can''t edit someone else''s personal fields either (as in Nest)'
);

reset role;
select is(
  (select name from public.profiles where id = '63000000-0000-4000-8000-00000000000a'),
  'Customer A2'::varchar,
  'A''s profile has only A''s own change'
);

-- set_user_role ------------------------------------------------------------------

select pg_temp.as_anon();
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-00000000000a', 'admin')$$,
  '42501', 'permission denied for function set_user_role',
  'anon: can''t call set_user_role'
);

select pg_temp.as_user('63000000-0000-4000-8000-00000000000a', 'customer');
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-00000000000a', 'admin')$$,
  '42501', 'FORBIDDEN',
  'customer: can''t promote themselves'
);

select pg_temp.as_user('63000000-0000-4000-8000-0000000000e1', 'editor');
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-00000000000b', 'editor')$$,
  '42501', 'FORBIDDEN',
  'editor: can''t change roles'
);

select pg_temp.as_user('63000000-0000-4000-8000-0000000000a1', 'admin');
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-0000000000a1', 'customer')$$,
  'P0001', 'OWN_ACCOUNT',
  'admin: not on their own account'
);
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-0000000000ff', 'editor')$$,
  'P0002', 'NOT_FOUND',
  'admin: an unknown user'
);
select is(
  (public.set_user_role('63000000-0000-4000-8000-00000000000b', 'editor')).role,
  'editor'::public.user_role,
  'admin: makes customer B an editor'
);
select is(
  (public.set_user_role('63000000-0000-4000-8000-0000000000a2', 'customer')).role,
  'customer'::public.user_role,
  'admin one: demotes admin two (another active admin remains: themselves)'
);

-- Admin two's token still says "admin" for up to 15 minutes; the database
-- doesn't. Nest trusted the token.
select pg_temp.as_user('63000000-0000-4000-8000-0000000000a2', 'admin');
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-0000000000a1', 'customer')$$,
  '42501', 'FORBIDDEN',
  'a demoted admin with a stale token can''t change roles (so can''t demote the last admin)'
);

reset role;
update public.profiles set role = 'admin', banned_until = now() + interval '1 day'
where id = '63000000-0000-4000-8000-0000000000a2';
select pg_temp.as_user('63000000-0000-4000-8000-0000000000a2', 'admin');
select throws_ok(
  $$select public.set_user_role('63000000-0000-4000-8000-00000000000a', 'editor')$$,
  '42501', 'FORBIDDEN',
  'a banned admin with a valid token can''t change roles'
);

reset role;
select is(
  array(select role::text from public.profiles where id::text like '63000000-%' order by id),
  array['customer', 'editor', 'admin', 'admin', 'editor'],
  'final roles: A customer, B editor, admin one admin, admin two (banned) admin, the editor'
);

select * from finish();
rollback;
