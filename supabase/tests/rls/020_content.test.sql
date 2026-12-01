-- Phase 3: the public content. Everyone reads what's published (and
-- available); staff read and write everything; nobody else writes.
--
-- How a refusal looks depends on the operation:
--   - no grant                      → error 42501 "permission denied for table …"
--   - insert / update's with check  → error 42501 "new row violates row-level security policy …"
--   - select / update / delete      → the rows are just skipped (0 rows, no error)
begin;
select plan(34);

-- Identity switching (each helper starts from postgres, so they can follow
-- each other) and a row counter for updates and deletes.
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
-- Functions start closed (20261201100000_grants.sql), pg_temp ones too.
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.affected(text)
  to anon, authenticated;

-- Fixtures (as postgres: RLS doesn't apply) ------------------------------------

insert into auth.users (id, email) values
  ('62000000-0000-4000-8000-000000000001', 'rls-customer@example.com'),
  ('62000000-0000-4000-8000-000000000002', 'rls-editor@example.com'),
  ('62000000-0000-4000-8000-000000000003', 'rls-admin@example.com');
update public.profiles set role = 'editor' where id = '62000000-0000-4000-8000-000000000002';
update public.profiles set role = 'admin' where id = '62000000-0000-4000-8000-000000000003';

insert into public.page (id, slug, title, published_at) values
  ('62000000-0000-4000-8000-000000000101', 'rls-published', 'Published', now() - interval '1 day'),
  ('62000000-0000-4000-8000-000000000102', 'rls-draft', 'Draft', null),
  ('62000000-0000-4000-8000-000000000103', 'rls-scheduled', 'Scheduled', now() + interval '1 day');
insert into public.page_section (id, page_id, type, data) values
  ('62000000-0000-4000-8000-000000000111', '62000000-0000-4000-8000-000000000101', 'content', '{"title": "On a published page"}'),
  ('62000000-0000-4000-8000-000000000112', '62000000-0000-4000-8000-000000000102', 'content', '{"title": "On a draft"}');

insert into public.blog_category (id, slug, name) values
  ('62000000-0000-4000-8000-000000000201', 'rls-news', 'RLS news');
insert into public.blog_post (id, slug, title, text, published_at) values
  ('62000000-0000-4000-8000-000000000202', 'rls-post-published', 'Published', 'Text', now() - interval '1 day'),
  ('62000000-0000-4000-8000-000000000203', 'rls-post-draft', 'Draft', 'Text', null);
insert into public.blog_post_to_category (blog_post_id, category_id) values
  ('62000000-0000-4000-8000-000000000202', '62000000-0000-4000-8000-000000000201'),
  ('62000000-0000-4000-8000-000000000203', '62000000-0000-4000-8000-000000000201');

insert into public.product_category (id, slug, name) values
  ('62000000-0000-4000-8000-000000000301', 'rls-category', 'RLS category');
insert into public.product (id, slug, title, price, available) values
  ('62000000-0000-4000-8000-000000000302', 'rls-available', 'Available', 1000, true),
  ('62000000-0000-4000-8000-000000000303', 'rls-unavailable', 'Unavailable', 1000, false);
insert into public.product_to_category (product_id, category_id) values
  ('62000000-0000-4000-8000-000000000302', '62000000-0000-4000-8000-000000000301'),
  ('62000000-0000-4000-8000-000000000303', '62000000-0000-4000-8000-000000000301');

insert into public.media (id, path, name, mime, size) values
  ('62000000-0000-4000-8000-000000000401', 'rls/photo.webp', 'photo.webp', 'image/webp', 100);

insert into public.site_settings (id, site_name) values (1, 'Simple Food') on conflict (id) do nothing;

-- anon: reads what's published ----------------------------------------------

select pg_temp.as_anon();

select is(
  array(select slug from public.page where slug like 'rls-%' order by slug),
  array['rls-published']::varchar[],
  'anon: only the published page (no draft, no scheduled page)'
);
select is(
  array(select id from public.page_section where page_id in (
    '62000000-0000-4000-8000-000000000101', '62000000-0000-4000-8000-000000000102')),
  array['62000000-0000-4000-8000-000000000111']::uuid[],
  'anon: only the sections of the published page'
);
select is(
  array(select slug from public.blog_post where slug like 'rls-%'),
  array['rls-post-published']::varchar[],
  'anon: only the published post'
);
select is(
  array(select blog_post_id from public.blog_post_to_category where category_id = '62000000-0000-4000-8000-000000000201'),
  array['62000000-0000-4000-8000-000000000202']::uuid[],
  'anon: a draft post''s category links are hidden too'
);
select is(
  array(select slug from public.product where slug like 'rls-%'),
  array['rls-available']::varchar[],
  'anon: only the available product'
);
select is(
  array(select product_id from public.product_to_category where category_id = '62000000-0000-4000-8000-000000000301'),
  array['62000000-0000-4000-8000-000000000302']::uuid[],
  'anon: an unavailable product''s category links are hidden too'
);
select ok(
  exists (select 1 from public.media where id = '62000000-0000-4000-8000-000000000401')
  and exists (select 1 from public.site_settings)
  and exists (select 1 from public.product_category where id = '62000000-0000-4000-8000-000000000301')
  and exists (select 1 from public.blog_category where id = '62000000-0000-4000-8000-000000000201'),
  'anon: reads media, settings and categories'
);

select throws_ok(
  $$insert into public.product (slug, title, price) values ('rls-anon', 'Anon', 1)$$,
  '42501', 'permission denied for table product',
  'anon: can''t insert (no grant)'
);
select throws_ok(
  $$update public.page set title = 'Hacked' where id = '62000000-0000-4000-8000-000000000101'$$,
  '42501', 'permission denied for table page',
  'anon: can''t update (no grant)'
);
select throws_ok(
  $$delete from public.menu_item$$,
  '42501', 'permission denied for table menu_item',
  'anon: can''t delete (no grant)'
);
select throws_ok(
  $$update public.site_settings set site_name = 'Hacked'$$,
  '42501', 'permission denied for table site_settings',
  'anon: can''t change the settings'
);

-- customer: reads the same, writes nothing --------------------------------------

select pg_temp.as_user('62000000-0000-4000-8000-000000000001', 'customer');

select is(
  array(select slug from public.page where slug like 'rls-%' order by slug),
  array['rls-published']::varchar[],
  'customer: only the published page'
);
select is(
  array(select slug from public.product where slug like 'rls-%'),
  array['rls-available']::varchar[],
  'customer: only the available product'
);
select throws_ok(
  $$insert into public.product (slug, title, price) values ('rls-customer', 'Customer', 1)$$,
  '42501', 'new row violates row-level security policy for table "product"',
  'customer: insert refused by the policy'
);
select is(
  pg_temp.affected($$update public.page set title = 'Hacked' where id = '62000000-0000-4000-8000-000000000101'$$),
  0,
  'customer: update affects no rows'
);
select is(
  pg_temp.affected($$delete from public.media where id = '62000000-0000-4000-8000-000000000401'$$),
  0,
  'customer: delete affects no rows'
);
select is(
  pg_temp.affected($$update public.site_settings set site_name = 'Hacked'$$),
  0,
  'customer: can''t change the settings'
);
select throws_ok(
  $$delete from public.site_settings$$,
  '42501', 'permission denied for table site_settings',
  'nobody deletes the settings row (no grant)'
);

-- A signed-in user without a user_role claim (e.g. a token issued before the
-- hook existed) counts as a customer.
select pg_temp.as_user('62000000-0000-4000-8000-000000000001', null);
select throws_ok(
  $$insert into public.media (path, name, mime, size) values ('rls/x.png', 'x.png', 'image/png', 1)$$,
  '42501', 'new row violates row-level security policy for table "media"',
  'no user_role: no writes'
);

reset role;
select is(
  (select title from public.page where id = '62000000-0000-4000-8000-000000000101'),
  'Published',
  'the page is unchanged after the refused writes'
);

-- editor: reads and writes everything ---------------------------------------------

select pg_temp.as_user('62000000-0000-4000-8000-000000000002', 'editor');

select is(
  (select count(*)::int from public.page where slug like 'rls-%'),
  3,
  'editor: sees drafts and scheduled pages'
);
select is(
  (select count(*)::int from public.page_section where page_id = '62000000-0000-4000-8000-000000000102'),
  1,
  'editor: sees a draft''s sections'
);
select is(
  (select count(*)::int from public.blog_post where slug like 'rls-%'),
  2,
  'editor: sees draft posts'
);
select is(
  (select count(*)::int from public.product where slug like 'rls-%'),
  2,
  'editor: sees unavailable products'
);
select lives_ok(
  $$insert into public.product (id, slug, title, price) values ('62000000-0000-4000-8000-000000000304', 'rls-new', 'New', 500)$$,
  'editor: inserts a product'
);
select lives_ok(
  $$insert into public.product_to_category (product_id, category_id) values ('62000000-0000-4000-8000-000000000304', '62000000-0000-4000-8000-000000000301')$$,
  'editor: links it to a category'
);
select is(
  pg_temp.affected($$update public.product set price = 600 where id = '62000000-0000-4000-8000-000000000304'$$),
  1,
  'editor: updates it'
);
select is(
  pg_temp.affected($$update public.page set published_at = now() where id = '62000000-0000-4000-8000-000000000102'$$),
  1,
  'editor: publishes a draft'
);
select is(
  pg_temp.affected($$update public.page_section set data = '{"title": "Edited"}' where id = '62000000-0000-4000-8000-000000000112'$$),
  1,
  'editor: edits a section'
);
select is(
  pg_temp.affected($$update public.site_settings set site_name = 'Simple Food!'$$),
  1,
  'editor: changes the settings'
);
select is(
  pg_temp.affected($$delete from public.product where id = '62000000-0000-4000-8000-000000000304'$$),
  1,
  'editor: deletes a product'
);
select lives_ok(
  $$insert into public.blog_category (slug, name) values ('rls-editor-category', 'Editor''s category')$$,
  'editor: inserts a blog category'
);

-- admin: the same rights as an editor -----------------------------------------------

select pg_temp.as_user('62000000-0000-4000-8000-000000000003', 'admin');
select is(
  pg_temp.affected($$delete from public.media where id = '62000000-0000-4000-8000-000000000401'$$),
  1,
  'admin: deletes media'
);

-- The published page is now visible to anon ----------------------------------------

select pg_temp.as_anon();
select ok(
  exists (select 1 from public.page where id = '62000000-0000-4000-8000-000000000102'),
  'anon: sees the draft once the editor published it'
);

reset role;
select * from finish();
rollback;
