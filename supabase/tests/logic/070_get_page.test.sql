-- Phase 4: get_page(slug). Every section type, resolved references
-- (deleted ones become null or drop out), product sources and their order,
-- unpublished slugs, and the same answer for anon and staff.
begin;
select plan(26);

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
-- One section of the test page, by id, as get_page returns it.
create function pg_temp.sec(p_id text) returns jsonb language sql as $$
  select s from jsonb_array_elements(public.get_page('gp-page') -> 'sections') as s where s ->> 'id' = p_id;
$$;
-- The slugs of a products section's products, in order: only this test's
-- products ("gp-"), so the seed's featured and favorite ones don't count.
create function pg_temp.slugs(p_id text) returns text[] language sql as $$
  select coalesce(array_agg(p ->> 'slug' order by n), '{}')
  from jsonb_array_elements(pg_temp.sec(p_id) -> 'products') with ordinality as x (p, n)
  where p ->> 'slug' like 'gp-%';
$$;
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.sec(text), pg_temp.slugs(text)
  to anon, authenticated;

-- Fixtures ----------------------------------------------------------------------

insert into auth.users (id, email) values ('67000000-0000-4000-8000-0000000000e1', 'gp-editor@example.com');
update public.profiles set role = 'editor' where id = '67000000-0000-4000-8000-0000000000e1';

insert into public.media (id, path, name, mime, size, alt, width, height) values
  ('67000000-0000-4000-8000-000000000001', 'gp/one.webp', 'one.webp', 'image/webp', 100, 'Один', 100, 50),
  ('67000000-0000-4000-8000-000000000002', 'gp/two.webp', 'two.webp', 'image/webp', 100, null, null, null);

insert into public.product_category (id, slug, name, position) values
  ('67000000-0000-4000-8000-000000000011', 'gp-second', 'Друга', 1),
  ('67000000-0000-4000-8000-000000000012', 'gp-first', 'Перша', 0);

-- Titles chosen so "by title" differs from insertion order.
insert into public.product (id, slug, title, price, available, featured, favorite, image_id) values
  ('67000000-0000-4000-8000-000000000021', 'gp-vareniky', 'Вареники', 9000, true, true, false, '67000000-0000-4000-8000-000000000001'),
  ('67000000-0000-4000-8000-000000000022', 'gp-banosh', 'Банош', 8000, true, true, true, null),
  ('67000000-0000-4000-8000-000000000023', 'gp-abrykos', 'Абрикос', 7000, false, true, true, null),
  ('67000000-0000-4000-8000-000000000024', 'gp-holubtsi', 'Голубці', 10000, true, false, false, null);
insert into public.product_to_category (product_id, category_id) values
  ('67000000-0000-4000-8000-000000000021', '67000000-0000-4000-8000-000000000011'),
  ('67000000-0000-4000-8000-000000000021', '67000000-0000-4000-8000-000000000012'),
  ('67000000-0000-4000-8000-000000000022', '67000000-0000-4000-8000-000000000011'),
  ('67000000-0000-4000-8000-000000000023', '67000000-0000-4000-8000-000000000011'),
  ('67000000-0000-4000-8000-000000000024', '67000000-0000-4000-8000-000000000011');

insert into public.blog_category (id, slug, name) values
  ('67000000-0000-4000-8000-000000000031', 'gp-news', 'Новини');

insert into public.page (id, slug, title, published_at, seo_title, seo_description, seo_share_image_id) values
  ('67000000-0000-4000-8000-000000000041', 'gp-page', 'Тестова', now() - interval '1 day', 'SEO', 'Опис', '67000000-0000-4000-8000-000000000001'),
  ('67000000-0000-4000-8000-000000000042', 'gp-draft', 'Чернетка', null, null, null, null),
  ('67000000-0000-4000-8000-000000000043', 'gp-scheduled', 'Запланована', now() + interval '1 day', null, null, null);

insert into public.page_section (id, page_id, position, type, data) values
  ('67000000-0000-4000-8000-000000000100', '67000000-0000-4000-8000-000000000041', 0, 'image-banner',
   '{"title": "Банер", "text": "<p>Текст</p>", "imageId": "67000000-0000-4000-8000-000000000001",
     "button": {"text": "До меню", "url": "/#menu"}, "backgroundColor": "#F5E6D3"}'),
  -- Same position as the banner, smaller id: comes first.
  ('67000000-0000-4000-8000-000000000099', '67000000-0000-4000-8000-000000000041', 0, 'content',
   '{"title": "Перший", "content": "<p>Привіт</p>", "embedCode": null}'),
  ('67000000-0000-4000-8000-000000000101', '67000000-0000-4000-8000-000000000041', 1, 'products',
   '{"title": "Хіти", "source": "featured"}'),
  ('67000000-0000-4000-8000-000000000102', '67000000-0000-4000-8000-000000000041', 2, 'products',
   '{"source": "favorite", "layout": "grid", "anchorId": "fav", "className": "wide"}'),
  ('67000000-0000-4000-8000-000000000103', '67000000-0000-4000-8000-000000000041', 3, 'products',
   '{"source": "category", "categoryId": "67000000-0000-4000-8000-000000000011"}'),
  ('67000000-0000-4000-8000-000000000104', '67000000-0000-4000-8000-000000000041', 4, 'products',
   '{"source": "selected", "productIds": ["67000000-0000-4000-8000-000000000024", "67000000-0000-4000-8000-000000000023",
     "67000000-0000-4000-8000-0000000000ff", "67000000-0000-4000-8000-000000000021"]}'),
  ('67000000-0000-4000-8000-000000000105', '67000000-0000-4000-8000-000000000041', 5, 'benefits',
   '{"title": "Чому ми", "items": [{"title": "Швидко", "iconId": "67000000-0000-4000-8000-000000000002"}, {"text": "Свіже", "title": null}]}'),
  ('67000000-0000-4000-8000-000000000106', '67000000-0000-4000-8000-000000000041', 6, 'articles',
   '{"anchorId": "articles", "button": {"text": "Більше", "url": "/news"}}'),
  ('67000000-0000-4000-8000-000000000107', '67000000-0000-4000-8000-000000000041', 7, 'image-gallery',
   '{"imageIds": ["67000000-0000-4000-8000-000000000002", "67000000-0000-4000-8000-000000000001"]}'),
  ('67000000-0000-4000-8000-000000000108', '67000000-0000-4000-8000-000000000041', 8, 'video',
   '{"videoUrl": "https://youtube.com/watch?v=x", "placeholderImageId": "67000000-0000-4000-8000-000000000001"}'),
  ('67000000-0000-4000-8000-000000000109', '67000000-0000-4000-8000-000000000041', 9, 'news',
   '{"title": "Новини", "blogCategoryId": "67000000-0000-4000-8000-000000000031"}'),
  ('67000000-0000-4000-8000-000000000110', '67000000-0000-4000-8000-000000000041', 10, 'contact',
   '{"title": "Контакти"}'),
  ('67000000-0000-4000-8000-000000000111', '67000000-0000-4000-8000-000000000041', 11, 'promo',
   '{"text": "Знижка", "iconId": "67000000-0000-4000-8000-000000000001", "imageId": "67000000-0000-4000-8000-0000000000ee", "invertLayout": true}'),
  ('67000000-0000-4000-8000-000000000112', '67000000-0000-4000-8000-000000000042', 0, 'content', '{"title": "Чернетка"}');

-- A referenced media item deleted after the sections were saved (jsonb has
-- no foreign keys).
delete from public.media where id = '67000000-0000-4000-8000-000000000002';

-- The resolved media item, as every section shows it.
create function pg_temp.m1() returns jsonb language sql as $$
  select '{"id": "67000000-0000-4000-8000-000000000001", "path": "gp/one.webp", "alt": "Один", "width": 100, "height": 50}'::jsonb;
$$;
grant execute on function pg_temp.m1() to anon, authenticated;

-- Unpublished slugs ----------------------------------------------------------------

select pg_temp.as_anon();
select is(public.get_page('gp-unknown'), null, 'an unknown slug: null');
select is(public.get_page('gp-draft'), null, 'a draft: null');
select is(public.get_page('gp-scheduled'), null, 'a scheduled page: null');

-- The page ---------------------------------------------------------------------

select is(
  public.get_page('gp-page') - 'sections',
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000041',
    'slug', 'gp-page',
    'title', 'Тестова',
    'seo', jsonb_build_object('title', 'SEO', 'description', 'Опис', 'shareImage', pg_temp.m1())
  ),
  'the page: id, slug, title and SEO with the share image'
);
select is(
  array(select s ->> 'id' from jsonb_array_elements(public.get_page('gp-page') -> 'sections') as s),
  array[
    '67000000-0000-4000-8000-000000000099', '67000000-0000-4000-8000-000000000100',
    '67000000-0000-4000-8000-000000000101', '67000000-0000-4000-8000-000000000102',
    '67000000-0000-4000-8000-000000000103', '67000000-0000-4000-8000-000000000104',
    '67000000-0000-4000-8000-000000000105', '67000000-0000-4000-8000-000000000106',
    '67000000-0000-4000-8000-000000000107', '67000000-0000-4000-8000-000000000108',
    '67000000-0000-4000-8000-000000000109', '67000000-0000-4000-8000-000000000110',
    '67000000-0000-4000-8000-000000000111'
  ],
  'sections by position, then id; another page''s sections not included'
);

-- Each type ----------------------------------------------------------------------

select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000100'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000100', 'type', 'image-banner', 'title', 'Банер',
    'text', '<p>Текст</p>', 'button', '{"text": "До меню", "url": "/#menu"}'::jsonb,
    'image', pg_temp.m1(), 'backgroundColor', '#F5E6D3'
  ),
  'image-banner'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000099'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000099', 'type', 'content', 'title', 'Перший',
    'content', '<p>Привіт</p>', 'button', null, 'image', null, 'embedCode', null
  ),
  'content: a key stored as null reads as missing'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000101') - 'products',
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000101', 'type', 'products', 'title', 'Хіти',
    'source', 'featured', 'layout', 'slider', 'anchorId', null, 'className', null
  ),
  'products: the fields, layout "slider" by default'
);
select is(
  pg_temp.slugs('67000000-0000-4000-8000-000000000101'),
  array['gp-banosh', 'gp-vareniky'],
  'products "featured": available ones by title (the unavailable Абрикос left out)'
);
select is(
  (select p from jsonb_array_elements(pg_temp.sec('67000000-0000-4000-8000-000000000101') -> 'products') as p
   where p ->> 'slug' = 'gp-vareniky'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000021', 'slug', 'gp-vareniky', 'title', 'Вареники',
    'description', null, 'price', 9000, 'weight', null, 'calories', null,
    'available', true, 'featured', true, 'favorite', false,
    'image', pg_temp.m1(),
    'categories', jsonb_build_array(
      jsonb_build_object('id', '67000000-0000-4000-8000-000000000012', 'name', 'Перша', 'slug', 'gp-first'),
      jsonb_build_object('id', '67000000-0000-4000-8000-000000000011', 'name', 'Друга', 'slug', 'gp-second')
    )
  ),
  'a product: every ProductDto field, its image, categories by position'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000102') - 'products' - 'id' - 'type' - 'title' - 'source',
  '{"layout": "grid", "anchorId": "fav", "className": "wide"}'::jsonb,
  'products: layout, anchorId and className as stored'
);
select is(
  pg_temp.slugs('67000000-0000-4000-8000-000000000102'),
  array['gp-banosh'],
  'products "favorite": available favorites'
);
select is(
  pg_temp.slugs('67000000-0000-4000-8000-000000000103'),
  array['gp-banosh', 'gp-vareniky', 'gp-holubtsi'],
  'products "category": the category''s available products by title'
);
select is(
  pg_temp.slugs('67000000-0000-4000-8000-000000000104'),
  array['gp-holubtsi', 'gp-vareniky'],
  'products "selected": the editor''s order, unavailable and missing products left out'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000105'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000105', 'type', 'benefits', 'title', 'Чому ми',
    'button', null,
    'items', jsonb_build_array(
      jsonb_build_object('title', 'Швидко', 'text', null, 'icon', null),
      jsonb_build_object('title', null, 'text', 'Свіже', 'icon', null)
    )
  ),
  'benefits: items in order, a deleted icon is null'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000106'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000106', 'type', 'articles', 'title', null,
    'button', '{"text": "Більше", "url": "/news"}'::jsonb, 'items', '[]'::jsonb,
    'anchorId', 'articles', 'className', null
  ),
  'articles: no items is an empty list'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000107'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000107', 'type', 'image-gallery', 'title', null,
    'images', jsonb_build_array(pg_temp.m1())
  ),
  'image-gallery: a deleted image drops out of the list'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000108'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000108', 'type', 'video', 'title', null,
    'description', null, 'videoUrl', 'https://youtube.com/watch?v=x', 'placeholderImage', pg_temp.m1()
  ),
  'video'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000109'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000109', 'type', 'news', 'title', 'Новини',
    'layout', 'slider',
    'blogCategory', jsonb_build_object('id', '67000000-0000-4000-8000-000000000031', 'name', 'Новини', 'slug', 'gp-news')
  ),
  'news: the blog category, layout "slider" by default'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000110'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000110', 'type', 'contact', 'title', 'Контакти',
    'content', null, 'secondaryContent', null, 'mapEmbedCode', null, 'showForm', false, 'formTitle', null
  ),
  'contact: showForm false by default'
);
select is(
  pg_temp.sec('67000000-0000-4000-8000-000000000111'),
  jsonb_build_object(
    'id', '67000000-0000-4000-8000-000000000111', 'type', 'promo', 'title', null,
    'text', 'Знижка', 'button', null, 'icon', pg_temp.m1(), 'image', null, 'invertLayout', true
  ),
  'promo: an unknown image id is null'
);
select is(
  (select count(distinct s ->> 'type')::int from jsonb_array_elements(public.get_page('gp-page') -> 'sections') as s),
  10,
  'all 10 section types are covered'
);

-- The same for staff (cache-safe) ----------------------------------------------------

select pg_temp.as_anon();
select set_config('test.anon_page', public.get_page('gp-page')::text, true);
select pg_temp.as_user('67000000-0000-4000-8000-0000000000e1', 'editor');
select is(public.get_page('gp-draft'), null, 'editor: a draft is null too');
select is(
  public.get_page('gp-page'),
  current_setting('test.anon_page')::jsonb,
  'editor: exactly what anon gets (no unavailable products)'
);

-- Seeded data ------------------------------------------------------------------------

select pg_temp.as_anon();
select ok(
  public.get_page('home') is null
  or jsonb_array_length(public.get_page('home') -> 'sections') > 0,
  'the seeded home page (when seeded) resolves'
);

-- Publishing makes it visible -------------------------------------------------------

reset role;
update public.page set published_at = now() - interval '1 minute' where id = '67000000-0000-4000-8000-000000000042';
select pg_temp.as_anon();
select is(
  jsonb_array_length(public.get_page('gp-draft') -> 'sections'),
  1,
  'once published, the page and its sections appear'
);

reset role;
select * from finish();
rollback;
