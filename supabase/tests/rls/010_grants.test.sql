-- Phase 3: pins every grant and every policy, so a change to either shows up
-- here first. The other files test what the policies let each role do.
begin;
select plan(66);

-- Table privileges ----------------------------------------------------------------

select table_privs_are('public', t, 'anon', privs, format('anon on %s', t))
from (values
  ('site_settings', array['SELECT']),
  ('menu', array['SELECT']),
  ('menu_item', array['SELECT']),
  ('product_category', array['SELECT']),
  ('product', array['SELECT']),
  ('product_to_category', array['SELECT']),
  ('blog_category', array['SELECT']),
  ('blog_post', array['SELECT']),
  ('blog_post_to_category', array['SELECT']),
  ('page', array['SELECT']),
  ('page_section', array['SELECT']),
  ('media', array['SELECT']),
  ('profiles', array[]::text[]),
  ('customer_order', array[]::text[]),
  ('order_item', array[]::text[]),
  ('contact_submission', array[]::text[])
) as x (t, privs);

select table_privs_are('public', t, 'authenticated', privs, format('authenticated on %s', t))
from (values
  ('site_settings', array['INSERT', 'SELECT', 'UPDATE']),
  ('menu', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('menu_item', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('product_category', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('product', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('product_to_category', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('blog_category', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('blog_post', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('blog_post_to_category', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('page', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('page_section', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('media', array['DELETE', 'INSERT', 'SELECT', 'UPDATE']),
  ('profiles', array['SELECT']),
  ('customer_order', array['SELECT']),
  ('order_item', array['SELECT']),
  ('contact_submission', array['DELETE', 'SELECT'])
) as x (t, privs);

-- Column privileges: the only column-level grants (UPDATE), and the columns
-- next to them that must stay read-only.
select column_privs_are('public', t, c, 'authenticated', privs, format('authenticated on %s.%s', t, c))
from (values
  ('profiles', 'name', array['SELECT', 'UPDATE']),
  ('profiles', 'phone', array['SELECT', 'UPDATE']),
  ('profiles', 'address', array['SELECT', 'UPDATE']),
  ('profiles', 'role', array['SELECT']),
  ('profiles', 'email', array['SELECT']),
  ('profiles', 'banned_until', array['SELECT']),
  ('customer_order', 'status', array['SELECT', 'UPDATE']),
  ('customer_order', 'subtotal', array['SELECT']),
  ('customer_order', 'user_id', array['SELECT']),
  ('contact_submission', 'handled_at', array['SELECT', 'UPDATE']),
  ('contact_submission', 'message', array['SELECT'])
) as x (t, c, privs);

-- Policies ------------------------------------------------------------------------

select policies_are('public', t, policies, format('policies on %s', t))
from (values
  ('site_settings', array['public read', 'staff insert', 'staff update']),
  ('menu', array['public read', 'staff insert', 'staff update', 'staff delete']),
  ('menu_item', array['public read', 'staff insert', 'staff update', 'staff delete']),
  ('product_category', array['public read', 'staff insert', 'staff update', 'staff delete']),
  ('blog_category', array['public read', 'staff insert', 'staff update', 'staff delete']),
  ('media', array['public read', 'staff insert', 'staff update', 'staff delete']),
  ('product', array['public read: available, staff all', 'staff insert', 'staff update', 'staff delete']),
  ('page', array['public read: published, staff all', 'staff insert', 'staff update', 'staff delete']),
  ('blog_post', array['public read: published, staff all', 'staff insert', 'staff update', 'staff delete']),
  ('page_section', array['public read: when the page is visible', 'staff insert', 'staff update', 'staff delete']),
  ('product_to_category', array['public read: when the product is visible', 'staff insert', 'staff update', 'staff delete']),
  ('blog_post_to_category', array['public read: when the post is visible', 'staff insert', 'staff update', 'staff delete']),
  ('profiles', array['own or staff read', 'own update']),
  ('customer_order', array['own or staff read', 'staff update']),
  ('order_item', array['read when the order is visible']),
  ('contact_submission', array['staff read', 'staff update', 'admin delete'])
) as x (t, policies);

select policies_are(
  'storage', 'objects',
  array['media: staff read', 'media: staff upload', 'media: staff update', 'media: staff delete'],
  'policies on storage.objects'
);

-- RLS stays on everywhere (also checked in phase 1's 001_schema).
select is(
  (select count(*)::int from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity),
  0,
  'every public table has RLS enabled'
);

-- Functions ---------------------------------------------------------------------

select function_privs_are('public', 'set_user_role', array['uuid', 'user_role'], 'anon', array[]::text[],
  'anon can''t call set_user_role');
select function_privs_are('public', 'set_user_role', array['uuid', 'user_role'], 'authenticated', array['EXECUTE'],
  'authenticated can call set_user_role (the admin check is inside)');
select ok(
  not exists (
    select 1 from information_schema.routine_privileges
    where routine_schema = 'public' and routine_name = 'set_user_role' and grantee = 'PUBLIC'
  ),
  'PUBLIC can''t call set_user_role'
);
select function_privs_are('public', 'is_staff', array[]::text[], 'anon', array['EXECUTE'],
  'anon can call is_staff (the content policies use it)');
select function_privs_are('public', 'has_role', array['user_role'], 'anon', array['EXECUTE'],
  'anon can call has_role');

select * from finish();
rollback;
