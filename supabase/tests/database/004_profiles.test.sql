-- Phase 1: every auth.users row gets a profile, and the copied columns
-- (email, confirmation, ban) follow auth.users.
begin;
select plan(12);

insert into auth.users (id, email, raw_user_meta_data)
values ('30000000-0000-4000-8000-000000000001', 'olena@example.com', '{"name": "  Олена  "}');

select is(
  (select name from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  'Олена',
  'a new user gets a profile, name from the sign-up metadata, trimmed'
);
select is(
  (select role::text from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  'customer',
  'new accounts are customers'
);
select is(
  (select email from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  'olena@example.com',
  'the email is copied'
);

insert into auth.users (id, email, raw_user_meta_data)
values ('30000000-0000-4000-8000-000000000002', 'petro.k@example.com', '{}');
select is(
  (select name from public.profiles where id = '30000000-0000-4000-8000-000000000002'),
  'petro.k',
  'without a name, the email''s local part'
);

insert into auth.users (id, email, raw_user_meta_data)
values ('30000000-0000-4000-8000-000000000003', 'x@example.com', '{"name": "Я"}');
select is(
  (select name from public.profiles where id = '30000000-0000-4000-8000-000000000003'),
  'Користувач',
  'when both are too short, a generic name: sign-up never fails on the name check'
);

-- Phase 7: the phone from the sign-up form.
insert into auth.users (id, email, raw_user_meta_data)
values ('30000000-0000-4000-8000-000000000004', 'ivan@example.com', '{"name": "Іван", "phone": " +380 67 123-45-67 "}');
select is(
  (select phone from public.profiles where id = '30000000-0000-4000-8000-000000000004'),
  '+380 67 123-45-67',
  'the sign-up phone is stored, trimmed'
);

insert into auth.users (id, email, raw_user_meta_data)
values ('30000000-0000-4000-8000-000000000005', 'bad.phone@example.com', '{"name": "Петро", "phone": "call me maybe"}');
select is(
  (select phone from public.profiles where id = '30000000-0000-4000-8000-000000000005'),
  null,
  'an invalid sign-up phone is dropped: the sign-up itself never fails on it'
);
select is(
  (select phone from public.profiles where id = '30000000-0000-4000-8000-000000000002'),
  null,
  'no phone in the metadata: none in the profile'
);

update auth.users
set email = 'olena.new@example.com', email_confirmed_at = now(), banned_until = now() + interval '1 day'
where id = '30000000-0000-4000-8000-000000000001';
select ok(
  (select email = 'olena.new@example.com' and email_confirmed_at is not null and banned_until > now()
   from public.profiles where id = '30000000-0000-4000-8000-000000000001'),
  'email, confirmation and ban changes are copied'
);

select throws_ok(
  $$update public.profiles set phone = 'not a phone' where id = '30000000-0000-4000-8000-000000000001'$$,
  '23514',
  'new row for relation "profiles" violates check constraint "CHK_profiles_phone"',
  'phones must match PHONE_PATTERN'
);

insert into public.customer_order (id, user_id, name, email, phone, shipping_method, subtotal)
values ('30000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000001', 'Олена', 'olena@example.com', '+380671234567', 'pickup', 100);
delete from auth.users where id = '30000000-0000-4000-8000-000000000001';

select is_empty(
  $$select 1 from public.profiles where id = '30000000-0000-4000-8000-000000000001'$$,
  'deleting the account deletes the profile'
);
select is(
  (select user_id from public.customer_order where id = '30000000-0000-4000-8000-000000000010'),
  null,
  'deleting the account keeps its orders (user_id set null)'
);

select * from finish();
rollback;
