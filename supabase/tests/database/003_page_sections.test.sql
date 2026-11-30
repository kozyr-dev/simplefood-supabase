-- Phase 1: page_section.data is validated per section type (S12), with the
-- failing fields in the error DETAIL, also when an editor (role
-- `authenticated`) writes it.
begin;
select plan(19);

insert into public.page (id, slug, title) values ('20000000-0000-4000-8000-000000000001', 'test-page', 'Test');

-- The DETAIL of the error a section write raises, or null if it's accepted.
create function pg_temp.section_error(section_type public.page_section_type, section_data jsonb)
returns text
language plpgsql
as $$
declare
  v_detail text;
begin
  insert into public.page_section (page_id, type, data)
  values ('20000000-0000-4000-8000-000000000001', section_type, section_data);
  return null;
exception when check_violation then
  get stacked diagnostics v_detail = pg_exception_detail;
  return coalesce(v_detail, 'check_violation without detail');
end;
$$;

-- Every type accepts a typical section -----------------------------------------
select is(pg_temp.section_error('image-banner',
  '{"title": "Hi", "text": "<p>x</p>", "button": {"text": "Go", "url": "/menu"}, "imageId": "019a1b2c-3d4e-7f50-8a6b-7c8d9e0f1a2b", "backgroundColor": "#AABBCC"}'),
  null, 'image-banner: valid');
select is(pg_temp.section_error('products',
  '{"title": "Супи", "source": "category", "categoryId": "019a1b2c-3d4e-7f50-8a6b-7c8d9e0f1a2b", "layout": "grid", "anchorId": "menu", "className": "a b"}'),
  null, 'products: valid');
select is(pg_temp.section_error('benefits', '{"title": "Чому ми", "items": [{"title": "Швидко", "text": "**60** хв", "iconId": null}]}'),
  null, 'benefits: valid');
select is(pg_temp.section_error('articles', '{"items": [], "anchorId": "about", "className": "wide"}'),
  null, 'articles: valid');
select is(pg_temp.section_error('image-gallery', '{"imageIds": ["019a1b2c-3d4e-7f50-8a6b-7c8d9e0f1a2b"]}'),
  null, 'image-gallery: valid');
select is(pg_temp.section_error('video', '{"videoUrl": "https://www.youtube.com/watch?v=abc", "description": "x"}'),
  null, 'video: valid');
select is(pg_temp.section_error('news', '{"layout": "list", "blogCategoryId": "019a1b2c-3d4e-7f50-8a6b-7c8d9e0f1a2b"}'),
  null, 'news: valid');
select is(pg_temp.section_error('content', '{"content": "<p>x</p>", "embedCode": "<iframe src=\"https://www.google.com/maps\"></iframe>"}'),
  null, 'content: valid');
select is(pg_temp.section_error('contact', '{"showForm": true, "formTitle": "Напишіть нам", "secondaryContent": null}'),
  null, 'contact: valid (null = not set)');
select is(pg_temp.section_error('promo', '{"invertLayout": false, "iconId": "019a1b2c-3d4e-7f50-8a6b-7c8d9e0f1a2b"}'),
  null, 'promo: valid');

-- Refusals, with the reason in DETAIL ----------------------------------------
select is(pg_temp.section_error('image-banner', '{"unknown": 1}'),
  'Additional properties are not allowed (''unknown'' was unexpected)', 'unknown keys are refused');
select is(pg_temp.section_error('image-banner', '{"backgroundColor": "red"}'),
  '"red" does not match "^#[0-9a-fA-F]{6}$"', 'backgroundColor must be #RRGGBB');
select is(pg_temp.section_error('products', '{"title": "x"}'),
  '"source" is a required property', 'products need a source');
select is(pg_temp.section_error('products', '{"source": "category"}'),
  '"categoryId" is a required property', 'source "category" needs categoryId');
select is(pg_temp.section_error('products', '{"source": "selected", "productIds": []}'),
  '[] has less than 1 item', 'source "selected" needs at least one product');
select is(pg_temp.section_error('video', '{"videoUrl": "http://www.youtube.com/watch?v=abc"}'),
  '"http://www.youtube.com/watch?v=abc" does not match "^https://[^\s/?#]+\.[^\s]+$"', 'video URLs must be https');
select isnt(pg_temp.section_error('image-banner', jsonb_build_object('title', repeat('x', 256))),
  null, 'titles are at most 255 characters');

-- As an editor would: role `authenticated` has no USAGE on schema private,
-- yet the trigger must still validate. A temporary policy lets the insert
-- through RLS (the real policies come in phase 3).
create policy "test: authenticated may insert" on public.page_section
  for insert to authenticated with check (true);
set local role authenticated;

select lives_ok(
  $$insert into public.page_section (page_id, type, data)
    values ('20000000-0000-4000-8000-000000000001', 'promo', '{"title": "Знижка"}')$$,
  'authenticated: a valid section is accepted'
);
select throws_ok(
  $$insert into public.page_section (page_id, type, data)
    values ('20000000-0000-4000-8000-000000000001', 'promo', '{"invertLayout": "yes"}')$$,
  '23514',
  'Invalid "promo" section data',
  'authenticated: an invalid section is refused by the trigger'
);

reset role;

select * from finish();
rollback;
