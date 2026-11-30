-- Phase 1: the checks that protect the data. They're the last line of
-- defence: the admin writes straight to the tables, without the old DTOs.
begin;
select plan(24);

-- Fixtures -------------------------------------------------------------------
insert into public.product (id, slug, title, price)
values ('10000000-0000-4000-8000-000000000001', 'test-soup', 'Test soup', 10000);

insert into public.customer_order (id, name, email, phone, address, shipping_method, subtotal)
values ('10000000-0000-4000-8000-000000000002', 'Іван', 'ivan@example.com', '+380 67 123 45 67', 'Kyiv', 'delivery', 20000);

-- Orders ---------------------------------------------------------------------
select throws_ok(
  $$insert into public.customer_order (name, email, phone, shipping_method, subtotal)
    values ('Іван', 'ivan@example.com', '+380671234567', 'delivery', 100)$$,
  '23514',
  'new row for relation "customer_order" violates check constraint "CHK_customer_order_delivery_address"',
  'a delivery order needs an address'
);
select lives_ok(
  $$insert into public.customer_order (name, email, phone, shipping_method, subtotal)
    values ('Іван', 'ivan@example.com', '+380671234567', 'pickup', 100)$$,
  'a pickup order needs no address'
);
select throws_ok(
  $$insert into public.customer_order (number, name, email, phone, shipping_method, subtotal)
    values (999, 'Іван', 'ivan@example.com', '+380671234567', 'pickup', 100)$$,
  '428C9',
  null,
  'the order number is GENERATED ALWAYS: nobody can set it'
);
select throws_ok(
  $$insert into public.customer_order (name, email, phone, shipping_method, subtotal)
    values ('Іван', 'ivan@example.com', 'call me', 'pickup', 100)$$,
  '23514',
  'new row for relation "customer_order" violates check constraint "CHK_customer_order_phone"',
  'an order phone must match PHONE_PATTERN'
);
select throws_ok(
  $$insert into public.customer_order (name, email, phone, shipping_method, subtotal)
    values ('Іван', 'ivan@example.com', '+380671234567', 'pickup', -1)$$,
  '23514', null, 'a negative subtotal is refused'
);

-- Order items ------------------------------------------------------------------
select throws_ok(
  $$insert into public.order_item (order_id, position, product_id, title, unit_price, quantity, line_total)
    values ('10000000-0000-4000-8000-000000000002', 0, '10000000-0000-4000-8000-000000000001', 'Test soup', 10000, 2, 10000)$$,
  '23514',
  'new row for relation "order_item" violates check constraint "CHK_order_item_line_total"',
  'line_total must equal unit_price * quantity'
);
select throws_ok(
  $$insert into public.order_item (order_id, position, title, unit_price, quantity, line_total)
    values ('10000000-0000-4000-8000-000000000002', 0, 'Test soup', 10000, 0, 0)$$,
  '23514',
  'new row for relation "order_item" violates check constraint "CHK_order_item_quantity_positive"',
  'quantity must be positive'
);
select lives_ok(
  $$insert into public.order_item (order_id, position, product_id, title, unit_price, quantity, line_total)
    values ('10000000-0000-4000-8000-000000000002', 0, '10000000-0000-4000-8000-000000000001', 'Test soup', 10000, 2, 20000)$$,
  'a correct item is accepted'
);
select throws_ok(
  $$insert into public.order_item (order_id, position, title, unit_price, quantity, line_total)
    values ('10000000-0000-4000-8000-000000000002', 0, 'Other', 100, 1, 100)$$,
  '23505', null, 'item positions are unique per order'
);

delete from public.product where id = '10000000-0000-4000-8000-000000000001';
select is(
  (select product_id from public.order_item where order_id = '10000000-0000-4000-8000-000000000002'),
  null,
  'deleting a product keeps the order item (product_id set null)'
);

-- Catalog, content, blog ---------------------------------------------------------
select throws_ok(
  $$insert into public.product (slug, title, price) values ('Борщ', 'Борщ', 100)$$,
  '23514',
  'new row for relation "product" violates check constraint "CHK_product_slug"',
  'slugs are lowercase latin, digits and single hyphens'
);
select throws_ok(
  $$insert into public.product (slug, title, price) values ('too-expensive', 'X', 100000001)$$,
  '23514',
  'new row for relation "product" violates check constraint "CHK_product_price_max"',
  'price has the admin''s upper limit'
);
select throws_ok(
  $$insert into public.page (slug, title) values ('bad--slug', 'X')$$,
  '23514', null, 'page slugs follow the slug rule'
);
select throws_ok(
  $$insert into public.blog_post (slug, title, text) values ('empty', 'Empty', '')$$,
  '23514',
  'new row for relation "blog_post" violates check constraint "CHK_blog_post_text_length"',
  'a blog post needs text'
);

-- The tests run with or without seed data: replace any seeded header menu.
delete from public.menu where key = 'header';
insert into public.menu (id, key) values ('10000000-0000-4000-8000-000000000003', 'header');
select throws_ok(
  $$insert into public.menu_item (menu_id, title, link) values ('10000000-0000-4000-8000-000000000003', 'X', ' JavaScript:alert(1)')$$,
  '23514',
  'new row for relation "menu_item" violates check constraint "CHK_menu_item_link"',
  'menu links can''t be javascript: URLs'
);
select lives_ok(
  $$insert into public.menu_item (menu_id, title, link, class_name) values ('10000000-0000-4000-8000-000000000003', 'Меню', '/#menu', 'nav-link active')$$,
  'a normal menu item is accepted'
);
select throws_ok(
  $$insert into public.menu (key) values ('header')$$,
  '23505', null, 'one menu per key'
);

select throws_ok(
  $$insert into public.site_settings (id, site_name) values (2, 'Second')$$,
  '23514',
  'new row for relation "site_settings" violates check constraint "CHK_site_settings_single_row"',
  'site_settings has a single row'
);
insert into public.site_settings (id, site_name) values (1, 'Test') on conflict (id) do nothing;
select throws_ok(
  $$update public.site_settings set facebook = 'javascript:alert(1)' where id = 1$$,
  '23514',
  'new row for relation "site_settings" violates check constraint "CHK_site_settings_facebook"',
  'social links must be https URLs'
);

select throws_ok(
  $$insert into public.media (path, name, mime, size, folder) values ('a.jpg', 'a.jpg', 'image/jpeg', 1, 'Bad Folder')$$,
  '23514',
  'new row for relation "media" violates check constraint "CHK_media_folder"',
  'media folders follow FOLDER'
);
select throws_ok(
  $$insert into public.contact_submission (name, email, message) values ('Іван', 'ivan@example.com', repeat('x', 5001))$$,
  '23514',
  'new row for relation "contact_submission" violates check constraint "CHK_contact_submission_message_length"',
  'contact messages are at most 5000 characters'
);
select throws_ok(
  $$insert into public.contact_submission (name, email, message) values ('Іван', 'not-an-email', 'Hi')$$,
  '23514', null, 'contact email needs an @'
);

-- updated_at --------------------------------------------------------------------
insert into public.product_category (id, name, slug, created_at, updated_at)
values ('10000000-0000-4000-8000-000000000004', 'Old', 'old', '2020-01-01', '2020-01-01');
update public.product_category set name = 'Renamed' where id = '10000000-0000-4000-8000-000000000004';
select isnt(
  (select updated_at from public.product_category where id = '10000000-0000-4000-8000-000000000004'),
  '2020-01-01 00:00:00+00'::timestamptz,
  'updating a row moves updated_at'
);
select is(
  (select created_at from public.product_category where id = '10000000-0000-4000-8000-000000000004'),
  '2020-01-01 00:00:00+00'::timestamptz,
  'created_at stays'
);

select * from finish();
rollback;
