-- Phase 3: orders. Customers read their own orders and items; staff read all
-- and change only the status; nobody inserts or deletes through the API
-- (place_order, phase 4, runs as service_role).
begin;
select plan(17);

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

-- Fixtures: orders of customers A and B and a guest, one item each.
insert into auth.users (id, email) values
  ('64000000-0000-4000-8000-00000000000a', 'rls-orders-a@example.com'),
  ('64000000-0000-4000-8000-00000000000b', 'rls-orders-b@example.com'),
  ('64000000-0000-4000-8000-0000000000e1', 'rls-orders-editor@example.com');
update public.profiles set role = 'editor' where id = '64000000-0000-4000-8000-0000000000e1';

insert into public.customer_order (id, user_id, name, email, phone, shipping_method, subtotal) values
  ('64000000-0000-4000-8000-000000000101', '64000000-0000-4000-8000-00000000000a', 'A', 'a@example.com', '+380671234567', 'pickup', 1000),
  ('64000000-0000-4000-8000-000000000102', '64000000-0000-4000-8000-00000000000b', 'B', 'b@example.com', '+380671234567', 'pickup', 1000),
  ('64000000-0000-4000-8000-000000000103', null, 'Guest', 'g@example.com', '+380671234567', 'pickup', 1000);
insert into public.order_item (order_id, position, title, unit_price, quantity, line_total)
select id, 0, 'Борщ', 1000, 1, 1000 from public.customer_order where id::text like '64000000-%';

create function pg_temp.visible_orders() returns uuid[] language sql as $$
  select coalesce(array_agg(id order by id), '{}') from public.customer_order where id::text like '64000000-%';
$$;
create function pg_temp.visible_items() returns uuid[] language sql as $$
  select coalesce(array_agg(order_id order by order_id), '{}') from public.order_item where order_id::text like '64000000-%';
$$;
grant execute on function pg_temp.visible_orders(), pg_temp.visible_items() to anon, authenticated;

-- Reading -----------------------------------------------------------------------

select pg_temp.as_anon();
select throws_ok($$select * from public.customer_order$$, '42501', 'permission denied for table customer_order',
  'anon: no access to orders');
select throws_ok($$select * from public.order_item$$, '42501', 'permission denied for table order_item',
  'anon: no access to order items');

select pg_temp.as_user('64000000-0000-4000-8000-00000000000a', 'customer');
select is(pg_temp.visible_orders(), array['64000000-0000-4000-8000-000000000101']::uuid[],
  'customer A: only their own order (not B''s, not the guest''s)');
select is(pg_temp.visible_items(), array['64000000-0000-4000-8000-000000000101']::uuid[],
  'customer A: only their own order''s items');

select pg_temp.as_user('64000000-0000-4000-8000-00000000000b', 'customer');
select is(pg_temp.visible_orders(), array['64000000-0000-4000-8000-000000000102']::uuid[],
  'customer B: only their own order');

select pg_temp.as_user('64000000-0000-4000-8000-0000000000e1', 'editor');
select is(cardinality(pg_temp.visible_orders()), 3, 'editor: every order');
select is(cardinality(pg_temp.visible_items()), 3, 'editor: every order''s items');

-- Writing -----------------------------------------------------------------------

select pg_temp.as_user('64000000-0000-4000-8000-00000000000a', 'customer');
select is(
  pg_temp.affected($$update public.customer_order set status = 'completed' where id = '64000000-0000-4000-8000-000000000101'$$),
  0,
  'customer A: can''t change their own order''s status (0 rows)'
);
select throws_ok(
  $$update public.customer_order set subtotal = 1 where id = '64000000-0000-4000-8000-000000000101'$$,
  '42501', 'permission denied for table customer_order',
  'customer A: can''t change the total (no column grant)'
);
select throws_ok(
  $$insert into public.customer_order (name, email, phone, shipping_method, subtotal)
    values ('A', 'a@example.com', '+380671234567', 'pickup', 1)$$,
  '42501', 'permission denied for table customer_order',
  'customer: can''t insert an order directly (place_order does)'
);

select pg_temp.as_user('64000000-0000-4000-8000-0000000000e1', 'editor');
select is(
  pg_temp.affected($$update public.customer_order set status = 'processing' where id = '64000000-0000-4000-8000-000000000103'$$),
  1,
  'editor: changes an order''s status'
);
select throws_ok(
  $$update public.customer_order set subtotal = 1 where id = '64000000-0000-4000-8000-000000000103'$$,
  '42501', 'permission denied for table customer_order',
  'editor: can''t change anything but the status'
);
select throws_ok(
  $$update public.customer_order set user_id = null where id = '64000000-0000-4000-8000-000000000101'$$,
  '42501', 'permission denied for table customer_order',
  'editor: can''t move an order to another account'
);
select throws_ok(
  $$update public.order_item set quantity = 2$$,
  '42501', 'permission denied for table order_item',
  'editor: order items are read-only'
);
select throws_ok(
  $$delete from public.customer_order where id = '64000000-0000-4000-8000-000000000103'$$,
  '42501', 'permission denied for table customer_order',
  'nobody deletes orders'
);
select throws_ok(
  $$insert into public.order_item (order_id, position, title, unit_price, quantity, line_total)
    values ('64000000-0000-4000-8000-000000000103', 1, 'Extra', 1, 1, 1)$$,
  '42501', 'permission denied for table order_item',
  'nobody adds order items directly'
);

reset role;
select is(
  array(select status::text from public.customer_order where id::text like '64000000-%' order by id),
  array['new', 'new', 'processing'],
  'only the editor''s status change went through'
);

select * from finish();
rollback;
