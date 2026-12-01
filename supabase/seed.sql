-- Local development data, loaded by `supabase db reset` (never by
-- `supabase db push`). Real content comes from the data import (phase 6).
--
-- Fixed ids (…-4000-8000-…), so section data can reference them and they're
-- easy to spot. Prices are kopiykas.

-- Settings ------------------------------------------------------------------
insert into public.site_settings (id, site_name, phone, address, working_hours, taking_orders_hours, facebook, instagram, seo_title, seo_description)
values (
  1,
  'Simple Food',
  '+380 44 000 00 00',
  'Київ, вул. Хрещатик, 1',
  'Пн–Нд 10:00–22:00',
  'Замовлення приймаємо 10:00–21:30',
  'https://facebook.com/',
  'https://instagram.com/',
  'Simple Food — доставка їжі',
  'Смачна домашня їжа з доставкою по Києву.'
);

-- Menus ---------------------------------------------------------------------
insert into public.menu (id, key) values
  ('00000000-0000-4000-8000-000000000001', 'header'),
  ('00000000-0000-4000-8000-000000000002', 'footer'),
  ('00000000-0000-4000-8000-000000000003', 'dropdown');

insert into public.menu_item (menu_id, title, link, class_name, item_group, position) values
  ('00000000-0000-4000-8000-000000000001', 'Головна', '/', null, 'main', 0),
  ('00000000-0000-4000-8000-000000000001', 'Меню', '/#menu', null, 'main', 1),
  ('00000000-0000-4000-8000-000000000001', 'Про нас', '/about', null, 'main', 2),
  ('00000000-0000-4000-8000-000000000001', 'Новини', '/news', null, 'main', 3),
  ('00000000-0000-4000-8000-000000000002', 'Про нас', '/about', null, 'main', 0),
  ('00000000-0000-4000-8000-000000000002', 'Доставка', '/delivery', null, 'main', 1),
  ('00000000-0000-4000-8000-000000000003', 'Меню', '/#menu', 'dropdown-main', 'main', 0),
  ('00000000-0000-4000-8000-000000000003', 'Супи', '/#menu', null, 'list', 0),
  ('00000000-0000-4000-8000-000000000003', 'Салати', '/#menu', null, 'list', 1);

-- Catalog -------------------------------------------------------------------
insert into public.product_category (id, name, slug, position) values
  ('00000000-0000-4000-8000-000000000101', 'Супи', 'soups', 0),
  ('00000000-0000-4000-8000-000000000102', 'Салати', 'salads', 1),
  ('00000000-0000-4000-8000-000000000103', 'Десерти', 'desserts', 2);

insert into public.product (id, slug, title, description, price, weight, calories, available, featured, favorite) values
  ('00000000-0000-4000-8000-000000000201', 'borshch', 'Борщ український', '<p>З пампушками та сметаною.</p>', 12500, 350, 280, true, true, true),
  ('00000000-0000-4000-8000-000000000202', 'kuriachyi-sup', 'Курячий суп', '<p>З локшиною домашнього виробництва.</p>', 9500, 300, 190, true, false, false),
  ('00000000-0000-4000-8000-000000000203', 'olivie', 'Олів''є', '<p>Класичний рецепт.</p>', 11000, 250, 320, true, true, false),
  ('00000000-0000-4000-8000-000000000204', 'grecky-salat', 'Грецький салат', null, 13500, 280, 210, true, false, true),
  ('00000000-0000-4000-8000-000000000205', 'syrnyky', 'Сирники', '<p>Зі сметаною або варенням.</p>', 10500, 220, 410, true, true, false),
  ('00000000-0000-4000-8000-000000000206', 'medivnyk', 'Медівник', null, 9000, 150, 450, false, false, false);

insert into public.product_to_category (product_id, category_id) values
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101'),
  ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000101'),
  ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000102'),
  ('00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000102'),
  ('00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000103'),
  ('00000000-0000-4000-8000-000000000206', '00000000-0000-4000-8000-000000000103');

-- Blog ----------------------------------------------------------------------
insert into public.blog_category (id, name, slug) values
  ('00000000-0000-4000-8000-000000000301', 'Новини', 'news');

insert into public.blog_post (id, slug, title, text, excerpt, published_at) values
  ('00000000-0000-4000-8000-000000000401', 'we-are-open', 'Ми відкрилися!',
   E'Раді вітати вас у **Simple Food**.\n\nТепер доставляємо по всьому Києву.',
   'Раді вітати вас у Simple Food. Тепер доставляємо по всьому Києву.',
   now() - interval '7 days'),
  ('00000000-0000-4000-8000-000000000402', 'new-menu', 'Нове зимове меню',
   'Чернетка: ще не опублікована.', 'Чернетка: ще не опублікована.', null);

insert into public.blog_post_to_category (blog_post_id, category_id) values
  ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000301'),
  ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000301');

-- Pages ---------------------------------------------------------------------
insert into public.page (id, slug, title, published_at, seo_title, seo_description) values
  ('00000000-0000-4000-8000-000000000501', 'home', 'Головна', now() - interval '30 days', 'Simple Food', 'Доставка домашньої їжі'),
  ('00000000-0000-4000-8000-000000000502', 'about', 'Про нас', now() - interval '30 days', 'Про нас', null),
  ('00000000-0000-4000-8000-000000000503', 'delivery', 'Доставка', null, null, null);

insert into public.page_section (page_id, position, type, data) values
  ('00000000-0000-4000-8000-000000000501', 0, 'image-banner',
   '{"title": "Домашня їжа з доставкою", "text": "<p>Готуємо щодня зі свіжих продуктів.</p>", "button": {"text": "До меню", "url": "/#menu"}, "backgroundColor": "#F5E6D3"}'),
  ('00000000-0000-4000-8000-000000000501', 1, 'products',
   '{"title": "Хіти продажу", "source": "featured", "layout": "slider"}'),
  ('00000000-0000-4000-8000-000000000501', 2, 'products',
   '{"title": "Супи", "source": "category", "categoryId": "00000000-0000-4000-8000-000000000101", "layout": "grid", "anchorId": "menu"}'),
  ('00000000-0000-4000-8000-000000000501', 3, 'products',
   '{"title": "Обране шефом", "source": "selected", "productIds": ["00000000-0000-4000-8000-000000000205", "00000000-0000-4000-8000-000000000201"], "layout": "grid"}'),
  ('00000000-0000-4000-8000-000000000501', 4, 'benefits',
   '{"title": "Чому ми", "items": [{"title": "Швидко", "text": "Доставка за **60 хвилин**."}, {"title": "Свіже", "text": "Готуємо в день замовлення."}]}'),
  ('00000000-0000-4000-8000-000000000501', 5, 'news',
   '{"title": "Новини", "layout": "slider", "blogCategoryId": "00000000-0000-4000-8000-000000000301"}'),
  ('00000000-0000-4000-8000-000000000501', 6, 'contact',
   '{"title": "Контакти", "content": "<p>Телефонуйте або пишіть нам.</p>", "showForm": true, "formTitle": "Напишіть нам"}'),
  ('00000000-0000-4000-8000-000000000502', 0, 'content',
   '{"title": "Про нас", "content": "<p>Simple Food — сімейна кухня з 2020 року.</p>"}'),
  ('00000000-0000-4000-8000-000000000502', 1, 'promo',
   '{"title": "Знижка 10%", "text": "На перше замовлення.", "button": {"text": "Замовити", "url": "/#menu"}, "invertLayout": false}'),
  ('00000000-0000-4000-8000-000000000503', 0, 'content',
   '{"title": "Доставка", "content": "<p>Сторінка-чернетка.</p>"}');

-- Contact -------------------------------------------------------------------
insert into public.contact_submission (name, email, message, handled_at) values
  ('Іван', 'ivan@example.com', 'Чи можна замовити на суботу?', null),
  ('Марія', 'maria@example.com', 'Дякую за смачну вечерю!', now() - interval '1 day');

-- Test accounts ---------------------------------------------------------------
-- LOCAL ONLY. The repo is public: never use these passwords anywhere else.
-- Every account's password is `password123`; all are confirmed.
--
-- Inserted straight into auth.users, as Auth itself would store them:
-- a bcrypt hash, and '' (not null) in the token columns, which Auth can't
-- read as null. Each needs an `email` identity to sign in with a password.
-- private.handle_new_user() creates the profiles; the roles are set below.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', a.id, 'authenticated', 'authenticated', a.email,
  extensions.crypt('password123', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', jsonb_build_object('name', a.name), now(), now(),
  '', '', '', ''
from (values
  ('00000000-0000-4000-8000-000000000901'::uuid, 'admin@example.com', 'Адміністратор'),
  ('00000000-0000-4000-8000-000000000902'::uuid, 'editor@example.com', 'Редактор'),
  ('00000000-0000-4000-8000-000000000903'::uuid, 'customer-a@example.com', 'Покупець А'),
  ('00000000-0000-4000-8000-000000000904'::uuid, 'customer-b@example.com', 'Покупець Б')
) as a (id, email, name);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
from auth.users as u
where u.id between '00000000-0000-4000-8000-000000000901' and '00000000-0000-4000-8000-000000000904';

update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000901';
update public.profiles set role = 'editor' where id = '00000000-0000-4000-8000-000000000902';
update public.profiles set phone = '+380671234567', address = 'Київ, вул. Січових Стрільців, 10'
where id = '00000000-0000-4000-8000-000000000903';
