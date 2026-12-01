-- Phase 3: contact messages. Staff read them and mark them handled; only
-- admins delete; customers and anon see nothing (submit_contact, phase 4,
-- runs as service_role).
begin;
select plan(13);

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

insert into auth.users (id, email) values
  ('65000000-0000-4000-8000-00000000000a', 'rls-contact-a@example.com'),
  ('65000000-0000-4000-8000-0000000000e1', 'rls-contact-editor@example.com'),
  ('65000000-0000-4000-8000-0000000000a1', 'rls-contact-admin@example.com');
update public.profiles set role = 'editor' where id = '65000000-0000-4000-8000-0000000000e1';
update public.profiles set role = 'admin' where id = '65000000-0000-4000-8000-0000000000a1';

insert into public.contact_submission (id, name, email, message) values
  ('65000000-0000-4000-8000-000000000101', 'Іван', 'ivan@example.com', 'Перше'),
  ('65000000-0000-4000-8000-000000000102', 'Марія', 'maria@example.com', 'Друге');

create function pg_temp.visible() returns integer language sql as $$
  select count(*)::int from public.contact_submission where id::text like '65000000-%';
$$;
grant execute on function pg_temp.visible() to anon, authenticated;

select pg_temp.as_anon();
select throws_ok($$select * from public.contact_submission$$, '42501', 'permission denied for table contact_submission',
  'anon: no access');

select pg_temp.as_user('65000000-0000-4000-8000-00000000000a', 'customer');
select is(pg_temp.visible(), 0, 'customer: sees no messages');
select throws_ok(
  $$insert into public.contact_submission (name, email, message) values ('A', 'a@example.com', 'Hi')$$,
  '42501', 'permission denied for table contact_submission',
  'customer: can''t insert directly (submit_contact does)'
);
select is(
  pg_temp.affected($$update public.contact_submission set handled_at = now()$$),
  0,
  'customer: can''t mark messages handled'
);
select is(
  pg_temp.affected($$delete from public.contact_submission$$),
  0,
  'customer: can''t delete messages'
);

select pg_temp.as_user('65000000-0000-4000-8000-0000000000e1', 'editor');
select is(pg_temp.visible(), 2, 'editor: reads the messages');
select is(
  pg_temp.affected($$update public.contact_submission set handled_at = now() where id = '65000000-0000-4000-8000-000000000101'$$),
  1,
  'editor: marks a message handled'
);
select throws_ok(
  $$update public.contact_submission set message = 'Edited' where id = '65000000-0000-4000-8000-000000000101'$$,
  '42501', 'permission denied for table contact_submission',
  'editor: can''t edit a message'
);
select is(
  pg_temp.affected($$delete from public.contact_submission where id = '65000000-0000-4000-8000-000000000101'$$),
  0,
  'editor: can''t delete (admins only)'
);

select pg_temp.as_user('65000000-0000-4000-8000-0000000000a1', 'admin');
select is(pg_temp.visible(), 2, 'admin: reads the messages');
select is(
  pg_temp.affected($$update public.contact_submission set handled_at = now() where id = '65000000-0000-4000-8000-000000000102'$$),
  1,
  'admin: marks a message handled'
);
select is(
  pg_temp.affected($$delete from public.contact_submission where id = '65000000-0000-4000-8000-000000000101'$$),
  1,
  'admin: deletes a message'
);

reset role;
select is(
  array(select message from public.contact_submission where id::text like '65000000-%' order by id),
  array['Друге'],
  'one message left, unedited'
);

select * from finish();
rollback;
