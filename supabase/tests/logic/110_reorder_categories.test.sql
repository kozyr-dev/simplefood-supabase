-- Phase 4: the admin's reorder and category functions, and the admin views.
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
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_message = message_text;
  return jsonb_build_object('code', v_code, 'message', v_message);
end $$;
create function pg_temp.section_order() returns text[] language sql as $$
  select array_agg(right(id::text, 2) order by position, id)
  from public.page_section where page_id = '6a000000-0000-4000-8000-000000000001';
$$;
create function pg_temp.product_categories() returns text[] language sql as $$
  select coalesce(array_agg(right(category_id::text, 2) order by category_id), '{}')
  from public.product_to_category where product_id = '6a000000-0000-4000-8000-000000000301';
$$;
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.error_of(text),
  pg_temp.section_order(), pg_temp.product_categories()
  to anon, authenticated;

-- Fixtures --------------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('6a000000-0000-4000-8000-0000000000e1', 'ro-editor@example.com'),
  ('6a000000-0000-4000-8000-0000000000c1', 'ro-customer@example.com');
update public.profiles set role = 'editor' where id = '6a000000-0000-4000-8000-0000000000e1';

insert into public.page (id, slug, title) values
  ('6a000000-0000-4000-8000-000000000001', 'ro-page', 'Порядок'),
  ('6a000000-0000-4000-8000-000000000002', 'ro-other', 'Інша');
insert into public.page_section (id, page_id, position, type, data) values
  ('6a000000-0000-4000-8000-000000000011', '6a000000-0000-4000-8000-000000000001', 0, 'content', '{}'),
  ('6a000000-0000-4000-8000-000000000012', '6a000000-0000-4000-8000-000000000001', 1, 'content', '{}'),
  ('6a000000-0000-4000-8000-000000000013', '6a000000-0000-4000-8000-000000000001', 2, 'content', '{}'),
  ('6a000000-0000-4000-8000-000000000021', '6a000000-0000-4000-8000-000000000002', 0, 'content', '{}');

insert into public.menu (id, key) values ('6a000000-0000-4000-8000-000000000101', 'header')
on conflict (key) do nothing;
-- The menu the seed may already have, or ours.
create temp table ro_menu as select id from public.menu where key = 'header';
delete from public.menu_item where menu_id = (select id from ro_menu);
insert into public.menu_item (id, menu_id, title, link, item_group, position) values
  ('6a000000-0000-4000-8000-000000000111', (select id from ro_menu), 'A', '/a', 'main', 0),
  ('6a000000-0000-4000-8000-000000000112', (select id from ro_menu), 'B', '/b', 'main', 1),
  ('6a000000-0000-4000-8000-000000000121', (select id from ro_menu), 'X', '/x', 'list', 0),
  ('6a000000-0000-4000-8000-000000000122', (select id from ro_menu), 'Y', '/y', 'list', 1);
grant select on ro_menu to authenticated;

insert into public.product_category (id, slug, name, position) values
  ('6a000000-0000-4000-8000-000000000201', 'ro-c1', 'C1', 0),
  ('6a000000-0000-4000-8000-000000000202', 'ro-c2', 'C2', 1),
  ('6a000000-0000-4000-8000-000000000203', 'ro-c3', 'C3', 2);
insert into public.product (id, slug, title, price) values
  ('6a000000-0000-4000-8000-000000000301', 'ro-product', 'Товар', 100);
insert into public.product_to_category (product_id, category_id) values
  ('6a000000-0000-4000-8000-000000000301', '6a000000-0000-4000-8000-000000000201');
insert into public.blog_category (id, slug, name) values
  ('6a000000-0000-4000-8000-000000000401', 'ro-b1', 'B1');
insert into public.blog_post (id, slug, title, text) values
  ('6a000000-0000-4000-8000-000000000501', 'ro-post', 'Пост', 'Текст');

-- Reordering page sections ---------------------------------------------------------------

select pg_temp.as_user('6a000000-0000-4000-8000-0000000000c1', 'customer');
select is(
  pg_temp.error_of($$select public.reorder_page_sections('6a000000-0000-4000-8000-000000000001',
    array['6a000000-0000-4000-8000-000000000013', '6a000000-0000-4000-8000-000000000012', '6a000000-0000-4000-8000-000000000011']::uuid[])$$),
  '{"code": "42501", "message": "FORBIDDEN"}'::jsonb,
  'a customer can''t reorder'
);

select pg_temp.as_user('6a000000-0000-4000-8000-0000000000e1', 'editor');
select lives_ok(
  $$select public.reorder_page_sections('6a000000-0000-4000-8000-000000000001',
    array['6a000000-0000-4000-8000-000000000013', '6a000000-0000-4000-8000-000000000011', '6a000000-0000-4000-8000-000000000012']::uuid[])$$,
  'an editor reorders a page''s sections'
);
select is(pg_temp.section_order(), array['13', '11', '12'], 'positions follow the new order');
select results_eq(
  $$select position from public.page_section where page_id = '6a000000-0000-4000-8000-000000000001' order by position$$,
  $$values (0), (1), (2)$$,
  'positions are 0, 1, 2'
);

select is(
  pg_temp.error_of(format($$select public.reorder_page_sections('6a000000-0000-4000-8000-000000000001', %L::uuid[])$$, ids)),
  '{"code": "P0001", "message": "ORDER_MISMATCH"}'::jsonb,
  'ORDER_MISMATCH: ' || why
)
from (values
  ('{6a000000-0000-4000-8000-000000000011,6a000000-0000-4000-8000-000000000012}', 'a section missing'),
  ('{6a000000-0000-4000-8000-000000000011,6a000000-0000-4000-8000-000000000012,6a000000-0000-4000-8000-000000000013,6a000000-0000-4000-8000-000000000021}', 'another page''s section added'),
  ('{6a000000-0000-4000-8000-000000000011,6a000000-0000-4000-8000-000000000011,6a000000-0000-4000-8000-000000000012}', 'a duplicate instead of one'),
  ('{}', 'an empty list')
) as x (ids, why);
select is(pg_temp.section_order(), array['13', '11', '12'], 'a refused reorder changes nothing');

-- Reordering menu items --------------------------------------------------------------------

select lives_ok(
  $$select public.reorder_menu_items((select id from ro_menu), 'list',
    array['6a000000-0000-4000-8000-000000000122', '6a000000-0000-4000-8000-000000000121']::uuid[])$$,
  'an editor reorders one group of a menu'
);
select results_eq(
  $$select right(id::text, 3), position from public.menu_item where menu_id = (select id from ro_menu) order by item_group, position$$,
  $$values ('111', 0), ('112', 1), ('122', 0), ('121', 1)$$,
  'only that group changed'
);
select is(
  pg_temp.error_of($$select public.reorder_menu_items((select id from ro_menu), 'list',
    array['6a000000-0000-4000-8000-000000000111', '6a000000-0000-4000-8000-000000000112']::uuid[])$$) ->> 'message',
  'ORDER_MISMATCH',
  'items of another group: ORDER_MISMATCH'
);

-- Reordering product categories (all of them, seeded ones included) --------------------------

select lives_ok(
  $$select public.reorder_product_categories(
    (select array_agg(id order by position desc, id) from public.product_category))$$,
  'an editor reverses the categories'
);
select is(
  (select array_agg(right(id::text, 3) order by position) from public.product_category where slug like 'ro-%'),
  array['203', '202', '201'],
  'the categories'' new order'
);
select is(
  pg_temp.error_of($$select public.reorder_product_categories(array['6a000000-0000-4000-8000-000000000201']::uuid[])$$) ->> 'message',
  'ORDER_MISMATCH',
  'a partial list of categories: ORDER_MISMATCH'
);

-- Categories of a product and a post ----------------------------------------------------------

select lives_ok(
  $$select public.set_product_categories('6a000000-0000-4000-8000-000000000301',
    array['6a000000-0000-4000-8000-000000000202', '6a000000-0000-4000-8000-000000000203', '6a000000-0000-4000-8000-000000000203']::uuid[])$$,
  'set_product_categories'
);
select is(pg_temp.product_categories(), array['02', '03'], 'replaced: C1 removed, C2 and C3 added, a duplicate counted once');
select lives_ok(
  $$select public.set_product_categories('6a000000-0000-4000-8000-000000000301', '{}')$$,
  'an empty list'
);
select is(pg_temp.product_categories(), array[]::text[], 'clears them');
select is(
  pg_temp.error_of($$select public.set_product_categories('6a000000-0000-4000-8000-000000000301',
    array['6a000000-0000-4000-8000-0000000002ff']::uuid[])$$) ->> 'code',
  '23503',
  'an unknown category: the foreign key refuses it'
);
select is(
  pg_temp.error_of($$select public.set_product_categories('6a000000-0000-4000-8000-0000000003ff', '{}')$$),
  '{"code": "P0002", "message": "NOT_FOUND"}'::jsonb,
  'an unknown product: NOT_FOUND'
);
select lives_ok(
  $$select public.set_blog_post_categories('6a000000-0000-4000-8000-000000000501',
    array['6a000000-0000-4000-8000-000000000401']::uuid[])$$,
  'set_blog_post_categories'
);

-- The admin views ------------------------------------------------------------------------------

select public.set_product_categories('6a000000-0000-4000-8000-000000000301',
  array['6a000000-0000-4000-8000-000000000201']::uuid[]);
select is(
  (select category_ids from public.admin_product where id = '6a000000-0000-4000-8000-000000000301'),
  array['6a000000-0000-4000-8000-000000000201']::uuid[],
  'admin_product: the product with its category_ids'
);
select is(
  (select category_ids from public.admin_blog_post where id = '6a000000-0000-4000-8000-000000000501'),
  array['6a000000-0000-4000-8000-000000000401']::uuid[],
  'admin_blog_post: the post (a draft) with its category_ids'
);

select pg_temp.as_user('6a000000-0000-4000-8000-0000000000c1', 'customer');
select is(
  (select count(*)::int from public.admin_product) + (select count(*)::int from public.admin_blog_post),
  0,
  'a customer sees nothing in the admin views'
);
select is(
  pg_temp.error_of($$select public.set_product_categories('6a000000-0000-4000-8000-000000000301', '{}')$$) ->> 'message',
  'FORBIDDEN',
  'a customer can''t change categories'
);

select pg_temp.as_anon();
select throws_ok(
  $$select * from public.admin_product$$,
  '42501', 'permission denied for view admin_product',
  'anon has no access to the admin views'
);

reset role;
select * from finish();
rollback;
