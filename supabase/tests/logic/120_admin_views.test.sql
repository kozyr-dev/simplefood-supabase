-- Phase 8: the admin's read views, the dashboard and the homepage guard.
-- Own fixtures only: passes on the seed, the imported data or nothing.
begin;
select plan(27);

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
create function pg_temp.error_of(p_sql text) returns jsonb language plpgsql as $$
declare
  v_code text;
  v_message text;
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
  return jsonb_build_object('code', v_code, 'message', v_message, 'detail', v_detail);
end $$;
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.error_of(text)
  to anon, authenticated;

-- Fixtures --------------------------------------------------------------------------------

insert into auth.users (id, email, email_confirmed_at, banned_until) values
  ('7a000000-0000-4000-8000-0000000000a1', 'av-admin@example.com', now(), null),
  ('7a000000-0000-4000-8000-0000000000e1', 'av-editor@example.com', now(), null),
  ('7a000000-0000-4000-8000-0000000000c1', 'av-customer@example.com', null, null),
  ('7a000000-0000-4000-8000-0000000000b1', 'av-banned@example.com', now(), now() + interval '1 day');
update public.profiles set role = 'admin' where id = '7a000000-0000-4000-8000-0000000000a1';
update public.profiles set role = 'editor' where id = '7a000000-0000-4000-8000-0000000000e1';

insert into public.page (id, slug, title, published_at) values
  ('7a000000-0000-4000-8000-000000000001', 'av-draft', 'Чернетка', null),
  ('7a000000-0000-4000-8000-000000000002', 'av-scheduled', 'Заплановано', now() + interval '1 minute'),
  ('7a000000-0000-4000-8000-000000000003', 'av-published', 'Опубліковано', now() - interval '1 minute');
insert into public.page (slug, title) values ('home', 'Home') on conflict (slug) do nothing;
insert into public.page_section (page_id, position, type, data) values
  ('7a000000-0000-4000-8000-000000000003', 0, 'content', '{}'),
  ('7a000000-0000-4000-8000-000000000003', 1, 'content', '{}');

insert into public.blog_post (id, slug, title, text, published_at) values
  ('7a000000-0000-4000-8000-000000000011', 'av-post', 'Пост', 'Текст', now() + interval '1 day');

insert into public.menu (key) values ('footer') on conflict (key) do nothing;
insert into public.menu_item (menu_id, item_group, position, title, link)
select id, 'main', 900 + n, 'av item ' || n, '/av' from public.menu, generate_series(1, 2) as n
where key = 'footer';

-- The dashboard's numbers before our orders and message, to compare deltas.
select pg_temp.as_user('7a000000-0000-4000-8000-0000000000e1', 'editor');
create temp table before_dashboard as select public.admin_dashboard() as d;
reset role;

insert into public.customer_order (id, name, email, phone, shipping_method, subtotal, created_at) values
  -- 23:30 yesterday in Kyiv: not "today".
  ('7a000000-0000-4000-8000-000000000021', 'AV', 'av@example.com', '0671234567', 'pickup', 100,
   (date_trunc('day', now() at time zone 'Europe/Kyiv') - interval '30 minutes') at time zone 'Europe/Kyiv'),
  -- A minute after midnight in Kyiv: today; and the newest order.
  ('7a000000-0000-4000-8000-000000000022', 'AV', 'av@example.com', '0671234567', 'pickup', 300,
   greatest(now() + interval '1 second',
            (date_trunc('day', now() at time zone 'Europe/Kyiv') + interval '1 minute') at time zone 'Europe/Kyiv'));
insert into public.order_item (order_id, position, title, unit_price, quantity, line_total) values
  ('7a000000-0000-4000-8000-000000000022', 0, 'Борщ', 100, 1, 100),
  ('7a000000-0000-4000-8000-000000000022', 1, 'Компот', 100, 2, 200);

insert into public.contact_submission (id, name, email, message, handled_at) values
  ('7a000000-0000-4000-8000-000000000031', 'AV', 'av@example.com', 'Нове', null),
  ('7a000000-0000-4000-8000-000000000032', 'AV', 'av@example.com', 'Оброблене', now());

-- As an editor ------------------------------------------------------------------------------
select pg_temp.as_user('7a000000-0000-4000-8000-0000000000e1', 'editor');

select is(
  (select array_agg(state order by slug) from public.admin_page where slug like 'av-%'),
  array['draft', 'published', 'scheduled'],
  'admin_page: draft (no date), published (past), scheduled (future)'
);
select is(
  (select section_count from public.admin_page where slug = 'av-published'),
  2, 'admin_page: section_count'
);
select is(
  (select state from public.admin_blog_post where slug = 'av-post'),
  'scheduled', 'admin_blog_post: state, after category_ids'
);
select is(
  (select item_count from public.admin_menu where key = 'footer'),
  (select count(*)::int from public.menu_item i join public.menu m on m.id = i.menu_id where m.key = 'footer'),
  'admin_menu: item_count'
);
select is(
  (select item_count from public.admin_order where id = '7a000000-0000-4000-8000-000000000022'),
  2, 'admin_order: item_count'
);
select is(
  (select array_agg(handled order by id) from public.admin_contact_message
   where id in ('7a000000-0000-4000-8000-000000000031', '7a000000-0000-4000-8000-000000000032')),
  array[false, true], 'admin_contact_message: handled'
);
select is((select count(*)::int from public.admin_user), 0, 'admin_user: nothing for an editor');

create temp table d as select public.admin_dashboard() as d;
select is(
  (select (d ->> 'ordersToday')::int from d) - (select (d ->> 'ordersToday')::int from before_dashboard),
  1, 'dashboard: today is Kyiv''s day (23:30 yesterday doesn''t count)'
);
select is(
  (select (d ->> 'ordersLast7Days')::int from d) - (select (d ->> 'ordersLast7Days')::int from before_dashboard),
  2, 'dashboard: both count in the last 7 days'
);
select is(
  (select (d ->> 'unhandledMessages')::int from d) - (select (d ->> 'unhandledMessages')::int from before_dashboard),
  1, 'dashboard: unhandled messages'
);
select is(
  (select array_agg(k order by k) from d, jsonb_object_keys(d -> 'ordersByStatus') as k),
  array['completed', 'declined', 'new', 'processing'],
  'dashboard: all four statuses'
);
select is(
  (select d -> 'latestOrders' -> 0 ->> 'id' from d),
  '7a000000-0000-4000-8000-000000000022', 'dashboard: the newest order first'
);
select ok(
  (select jsonb_array_length(d -> 'latestOrders') <= 5 from d),
  'dashboard: at most 5 latest orders'
);
select is(
  (select jsonb_object_keys(d -> 'latestOrders' -> 0) from d order by 1 limit 1),
  'createdAt', 'dashboard: camelCase keys'
);

-- The homepage guard (as an editor, who may edit pages).
select is(
  pg_temp.error_of($$delete from public.page where slug = 'home'$$) ->> 'message',
  'HOME_PAGE', 'the homepage can''t be deleted'
);
select is(
  pg_temp.error_of($$update public.page set slug = 'start' where slug = 'home'$$) ->> 'detail',
  'The homepage keeps the slug "home"', 'nor renamed'
);
select is(
  pg_temp.error_of($$update public.page set title = 'Головна' where slug = 'home'$$),
  null, 'its other fields can change'
);
select is(
  pg_temp.error_of($$update public.page set slug = 'av-renamed' where slug = 'av-draft'$$),
  null, 'other pages can be renamed'
);

-- As an admin -------------------------------------------------------------------------------
select pg_temp.as_user('7a000000-0000-4000-8000-0000000000a1', 'admin');

select is(
  (select array_agg(email || ':' || blocked || ':' || email_verified order by email)
   from public.admin_user where email like 'av-%'),
  array['av-admin@example.com:false:true', 'av-banned@example.com:true:true',
        'av-customer@example.com:false:false', 'av-editor@example.com:false:true'],
  'admin_user: blocked and email_verified, for admins'
);
select ok(public.admin_dashboard() ? 'ordersByStatus', 'dashboard: admins too');

-- As a customer and anon --------------------------------------------------------------------
select pg_temp.as_user('7a000000-0000-4000-8000-0000000000c1', 'customer');

select is(
  (select count(*)::int from public.admin_page) + (select count(*)::int from public.admin_menu)
  + (select count(*)::int from public.admin_order) + (select count(*)::int from public.admin_contact_message)
  + (select count(*)::int from public.admin_user) + (select count(*)::int from public.admin_blog_post)
  + (select count(*)::int from public.admin_product),
  0, 'a customer gets no rows from any admin view'
);
select is(
  pg_temp.error_of('select public.admin_dashboard()') ->> 'message',
  'FORBIDDEN', 'dashboard: FORBIDDEN for a customer'
);
select is(
  pg_temp.error_of($$delete from public.page where slug = 'av-published'$$),
  null, 'a customer''s delete just matches nothing (RLS)'
);

select pg_temp.as_anon();
select is(
  pg_temp.error_of('select * from public.admin_page') ->> 'code',
  '42501', 'anon can''t read the admin views'
);
select is(
  pg_temp.error_of('select public.admin_dashboard()') ->> 'code',
  '42501', 'anon can''t call the dashboard'
);

reset role;
select is(
  (select count(*)::int from public.page where slug = 'av-published'),
  1, 'the customer''s delete removed nothing'
);
select is(
  (select count(*)::int from public.page where slug = 'home'),
  1, 'the homepage is still there'
);

select * from finish();
rollback;
