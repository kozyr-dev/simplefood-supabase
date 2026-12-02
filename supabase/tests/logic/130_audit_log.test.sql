-- Phase 8, step 8: the audit log. One entry per real change, the right
-- actor, column names only, admins read it, nobody writes it directly.
begin;
select plan(20);

create function pg_temp.as_user(p_id uuid, p_role text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated', 'user_role', p_role)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
declare
  v_code text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_code = returned_sqlstate;
  return v_code;
end $$;
-- Our entries only (the database may hold others).
create function pg_temp.entries(p_table text, p_record text)
returns table (operation text, changed_columns text[], actor uuid)
language sql as $$
  select operation, changed_columns, actor from public.audit_log
  where table_name = p_table and record_id = p_record order by id;
$$;
grant execute on function pg_temp.as_user(uuid, text), pg_temp.error_of(text), pg_temp.entries(text, text) to authenticated;

-- Fixtures (as postgres: the setup itself isn't what's tested) ------------------------------
insert into auth.users (id, email) values
  ('7b000000-0000-4000-8000-0000000000a1', 'al-admin@example.com'),
  ('7b000000-0000-4000-8000-0000000000a2', 'al-admin2@example.com'),
  ('7b000000-0000-4000-8000-0000000000e1', 'al-editor@example.com'),
  ('7b000000-0000-4000-8000-0000000000c1', 'al-customer@example.com');
update public.profiles set role = 'admin'
where id in ('7b000000-0000-4000-8000-0000000000a1', '7b000000-0000-4000-8000-0000000000a2');
update public.profiles set role = 'editor' where id = '7b000000-0000-4000-8000-0000000000e1';
insert into public.product_category (id, name, slug) values
  ('7b000000-0000-4000-8000-000000000101', 'AL', 'al-category');
insert into public.customer_order (id, name, email, phone, shipping_method, subtotal) values
  ('7b000000-0000-4000-8000-000000000201', 'AL', 'al-secret@example.com', '0671234567', 'pickup', 100);
insert into public.contact_submission (id, name, email, message) values
  ('7b000000-0000-4000-8000-000000000301', 'AL', 'al-secret@example.com', 'al-secret message');
-- Start from a clean slate for our records (the fixtures' own inserts).
delete from public.audit_log where record_id like '7b000000-%';

select is(
  (select count(*)::int from public.audit_log
   where record_id in ('7b000000-0000-4000-8000-000000000201', '7b000000-0000-4000-8000-000000000301',
                       '7b000000-0000-4000-8000-0000000000c1')),
  0, 'new orders, messages and sign-ups (from the site and Auth) aren''t logged'
);

-- As an editor ------------------------------------------------------------------------------
select pg_temp.as_user('7b000000-0000-4000-8000-0000000000e1', 'editor');

insert into public.product (id, slug, title, price) values
  ('7b000000-0000-4000-8000-000000000401', 'al-product', 'AL', 1000);
update public.product set price = 1200, title = 'AL 2' where id = '7b000000-0000-4000-8000-000000000401';
update public.product set price = 1200 where id = '7b000000-0000-4000-8000-000000000401';
select public.set_product_categories('7b000000-0000-4000-8000-000000000401', array['7b000000-0000-4000-8000-000000000101'::uuid]);
update public.customer_order set status = 'processing' where id = '7b000000-0000-4000-8000-000000000201';
update public.contact_submission set handled_at = now() where id = '7b000000-0000-4000-8000-000000000301';
delete from public.product where id = '7b000000-0000-4000-8000-000000000401';

select is(
  pg_temp.error_of('select * from public.audit_log limit 1'),
  null, 'an editor may query the log...'
);
select is((select count(*)::int from public.audit_log), 0, '...but gets no rows');
select is(pg_temp.error_of($$insert into public.audit_log (table_name, record_id, operation) values ('x', 'x', 'insert')$$),
  '42501', 'nobody inserts entries directly');

-- As an admin -------------------------------------------------------------------------------
select pg_temp.as_user('7b000000-0000-4000-8000-0000000000a1', 'admin');
select public.set_user_role('7b000000-0000-4000-8000-0000000000c1', 'editor');

select is(pg_temp.error_of($$update public.audit_log set operation = 'delete'$$), '42501', 'nor updates them');
select is(pg_temp.error_of($$delete from public.audit_log$$), '42501', 'nor deletes them');

select is(
  array(select operation from pg_temp.entries('product', '7b000000-0000-4000-8000-000000000401')),
  array['insert', 'update', 'delete'],
  'product: insert, one update (the save without a change wrote nothing), delete'
);
select is(
  (select changed_columns from pg_temp.entries('product', '7b000000-0000-4000-8000-000000000401') where operation = 'update'),
  array['price', 'title'], 'the changed column names, without updated_at'
);
select ok(
  (select bool_and(actor = '7b000000-0000-4000-8000-0000000000e1') from pg_temp.entries('product', '7b000000-0000-4000-8000-000000000401')),
  'the editor is the actor'
);
select is(
  (select array_agg(operation order by operation) from public.audit_log
   where table_name = 'product_to_category'
     and record_id = '7b000000-0000-4000-8000-000000000101/7b000000-0000-4000-8000-000000000401'),
  array['delete', 'insert'],
  'link rows: their two ids as the record (insert, then the cascade''s delete)'
);
select is(
  (select changed_columns from pg_temp.entries('customer_order', '7b000000-0000-4000-8000-000000000201')),
  array['status'], 'an order''s status change'
);
select is(
  (select changed_columns from pg_temp.entries('contact_submission', '7b000000-0000-4000-8000-000000000301')),
  array['handled_at'], 'a message marked handled'
);
select is(
  array(select actor::text || ':' || array_to_string(changed_columns, ',') from pg_temp.entries('profiles', '7b000000-0000-4000-8000-0000000000c1')),
  array['7b000000-0000-4000-8000-0000000000a1:role'],
  'a role change through set_user_role: the admin is the actor'
);
select ok(
  (select count(*) from public.audit_log) > 0,
  'an admin reads the log'
);
select is(
  (select actor_name from public.admin_audit_log where record_id = '7b000000-0000-4000-8000-0000000000c1' limit 1),
  (select name from public.profiles where id = '7b000000-0000-4000-8000-0000000000a1'),
  'admin_audit_log: the actor''s name'
);

reset role;
select is(
  (select count(*)::int from public.audit_log where audit_log::text like '%al-secret%'),
  0, 'no values are stored, only names'
);

-- A customer's own profile edit is theirs.
select pg_temp.as_user('7b000000-0000-4000-8000-0000000000e1', 'editor');
update public.profiles set phone = '0501112233' where id = '7b000000-0000-4000-8000-0000000000e1';
reset role;
select is(
  (select actor from pg_temp.entries('profiles', '7b000000-0000-4000-8000-0000000000e1') order by 1 limit 1),
  '7b000000-0000-4000-8000-0000000000e1'::uuid, 'a user''s own profile edit names them'
);

-- Retention ---------------------------------------------------------------------------------
insert into public.audit_log (at, table_name, record_id, operation)
values (now() - interval '91 days', 'product', '7b-old', 'delete'),
       (now() - interval '89 days', 'product', '7b-recent', 'delete');
set local role service_role;
select ok(public.prune_audit_log() >= 1, 'prune_audit_log deletes entries older than 90 days');
reset role;
select is(
  (select array_agg(record_id order by record_id) from public.audit_log where record_id like '7b-%'),
  array['7b-recent'], 'and keeps the newer ones'
);
select is(
  has_function_privilege('authenticated', 'public.prune_audit_log()', 'execute'),
  false, 'only service_role prunes'
);

select * from finish();
rollback;
