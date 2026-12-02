-- Phase 1: the schema exists as designed, and every table is locked down
-- (RLS on, no policies yet: the API sees nothing until phase 3).
begin;
select plan(13);

select tables_are(
  'public',
  array[
    'media',
    'product_category', 'product', 'product_to_category',
    'menu', 'menu_item', 'site_settings',
    'blog_category', 'blog_post', 'blog_post_to_category',
    'page', 'page_section',
    'profiles',
    'customer_order', 'order_item',
    'contact_submission',
    'audit_log'
  ],
  'public has exactly the app tables'
);

select is(
  (select array_agg(c.relname::text order by c.relname)
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  null,
  'RLS is enabled on every public table'
);

select enum_has_labels('public', 'page_section_type',
  array['image-banner', 'products', 'benefits', 'articles', 'image-gallery', 'video', 'news', 'content', 'contact', 'promo'],
  'page_section_type has the 10 section types in order');
select enum_has_labels('public', 'order_status', array['new', 'processing', 'declined', 'completed'], 'order_status labels');
select enum_has_labels('public', 'shipping_method', array['delivery', 'pickup'], 'shipping_method labels');
select enum_has_labels('public', 'user_role', array['customer', 'editor', 'admin'], 'user_role labels');
select enum_has_labels('public', 'menu_key', array['header', 'footer', 'dropdown'], 'menu_key labels');

select has_column('public', 'media', 'path', 'media has path (the Storage key)');
select hasnt_column('public', 'media', 'formats', 'media has no formats (next/image makes the sizes)');
select has_column('public', 'blog_post', 'excerpt', 'blog_post has excerpt (S13)');
select fk_ok('public', 'profiles', 'id', 'auth', 'users', 'id', 'profiles.id references auth.users');
select fk_ok('public', 'customer_order', 'user_id', 'public', 'profiles', 'id', 'customer_order.user_id references profiles');

select is(
  (select count(*)::int from pg_trigger t join pg_class c on c.oid = t.tgrelid
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and t.tgname = 'set_updated_at'),
  14,
  'every table with updated_at (all but the two link tables) has the set_updated_at trigger'
);

select * from finish();
rollback;
