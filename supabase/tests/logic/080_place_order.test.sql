-- Phase 4: place_order. Prices from the database, every unavailable line
-- reported at once, line validation, inactive accounts, and nothing stored
-- when it fails. Called as service_role, like the site's route handler.
begin;
select plan(29);

-- { code, message, detail } of the error a statement raises, or null.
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
-- A place_order call with these lines and otherwise valid pickup details.
create function pg_temp.order_sql(p_items text, p_user uuid default null) returns text language sql as $$
  select format(
    $f$select public.place_order(%L::jsonb, 'Тест', 'po@example.com', '+380671234567', 'pickup', p_user_id => %L)$f$,
    p_items, p_user
  );
$$;
create function pg_temp.order_count() returns integer language sql as $$
  select count(*)::int from public.customer_order where email in ('po@example.com', 'po-user@example.com');
$$;
grant execute on function pg_temp.error_of(text), pg_temp.order_sql(text, uuid), pg_temp.order_count()
  to anon, authenticated, service_role;

-- Fixtures --------------------------------------------------------------------------

insert into public.product (id, slug, title, price, available) values
  ('68000000-0000-4000-8000-000000000001', 'po-borshch', 'Борщ', 12500, true),
  ('68000000-0000-4000-8000-000000000002', 'po-varenyky', 'Вареники', 9000, true),
  ('68000000-0000-4000-8000-000000000003', 'po-off', 'Знято з меню', 5000, false),
  ('68000000-0000-4000-8000-000000000004', 'po-huge', 'Бенкет', 100000000, true),
  ('68000000-0000-4000-8000-00000000000a', 'po-pyrih', 'Пиріг', 6000, true);

insert into auth.users (id, email) values
  ('68000000-0000-4000-8000-0000000000a1', 'po-user@example.com'),
  ('68000000-0000-4000-8000-0000000000b1', 'po-banned@example.com');
update public.profiles set banned_until = now() + interval '1 day' where id = '68000000-0000-4000-8000-0000000000b1';

-- Who may call it ---------------------------------------------------------------------

set local role anon;
select throws_ok(
  pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]'),
  '42501', 'permission denied for function place_order',
  'anon can''t place orders directly (only the route handler, as service_role)'
);
reset role;
set local role authenticated;
select throws_ok(
  pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]'),
  '42501', 'permission denied for function place_order',
  'authenticated neither'
);
reset role;

set local role service_role;

-- A guest order -------------------------------------------------------------------------

select set_config('test.order', public.place_order(
  '[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 2},
    {"productId": "68000000-0000-4000-8000-000000000002", "quantity": 1}]',
  '  Тест  ', ' po@example.com ', '+380671234567', 'pickup', 'Київ, вул. Хрещатик, 1', '   '
)::text, true);

select is(
  current_setting('test.order')::jsonb - 'id' - 'number' - 'createdAt' - 'items',
  '{"status": "new", "shippingMethod": "pickup", "name": "Тест", "email": "po@example.com",
    "phone": "+380671234567", "address": null, "comments": null, "subtotal": 34000}'::jsonb,
  'guest pickup: trimmed, no address for pickup, an empty comment is null, subtotal from the database'
);
select is(
  current_setting('test.order')::jsonb -> 'items',
  '[{"productId": "68000000-0000-4000-8000-000000000001", "title": "Борщ", "unitPrice": 12500, "quantity": 2, "lineTotal": 25000},
    {"productId": "68000000-0000-4000-8000-000000000002", "title": "Вареники", "unitPrice": 9000, "quantity": 1, "lineTotal": 9000}]'::jsonb,
  'the items: titles and prices copied from the products, in the cart''s order'
);
select ok(
  (current_setting('test.order')::jsonb ->> 'number')::bigint > 0
  and current_setting('test.order')::jsonb ? 'createdAt',
  'the order number and creation time are returned'
);
select results_eq(
  format($$select user_id, subtotal from public.customer_order where id = %L$$, current_setting('test.order')::jsonb ->> 'id'),
  $$values (null::uuid, 34000)$$,
  'stored as a guest order'
);
select results_eq(
  format($$select position, unit_price, line_total from public.order_item where order_id = %L order by position$$,
    current_setting('test.order')::jsonb ->> 'id'),
  $$values (0::smallint, 12500, 25000), (1::smallint, 9000, 9000)$$,
  'its items stored with positions 0 and 1'
);

-- A signed-in customer's delivery -------------------------------------------------------

select set_config('test.order', public.place_order(
  '[{"productId": "68000000-0000-4000-8000-000000000002", "quantity": 3}]',
  'Покупець', 'po-user@example.com', '+380671234567', 'delivery', ' Київ, вул. Січових Стрільців, 10 ', ' Двічі дзвоніть ',
  '68000000-0000-4000-8000-0000000000a1'
)::text, true);
select results_eq(
  format($$select user_id, address, comments, subtotal from public.customer_order where id = %L$$,
    current_setting('test.order')::jsonb ->> 'id'),
  $$values ('68000000-0000-4000-8000-0000000000a1'::uuid, 'Київ, вул. Січових Стрільців, 10'::varchar, 'Двічі дзвоніть'::varchar, 27000)$$,
  'a customer''s delivery: linked to the account, address and comment trimmed'
);
select lives_ok(
  pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]'),
  'a valid one-line order'
);
select lives_ok(
  pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 99}]'),
  'quantity 99 is allowed'
);
select is(
  pg_temp.error_of(pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-00000000000A", "quantity": 1},
                                       {"productId": "68000000-0000-4000-8000-000000000002", "quantity": 1}]')),
  null,
  'uppercase product ids are accepted'
);

-- Unavailable products ----------------------------------------------------------------------

select set_config('test.count', pg_temp.order_count()::text, true);
select is(
  pg_temp.error_of(pg_temp.order_sql(
    '[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1},
      {"productId": "68000000-0000-4000-8000-000000000003", "quantity": 1},
      {"productId": "68000000-0000-4000-8000-0000000000ff", "quantity": 1}]')),
  jsonb_build_object(
    'code', 'P0001',
    'message', 'PRODUCTS_UNAVAILABLE',
    'detail', '[{"field": "items.1.productId", "messages": ["product is not available"]}, {"field": "items.2.productId", "messages": ["product is not available"]}]'
  ),
  'an unavailable and an unknown product: both lines reported, 0-based, as JSON'
);
select is(
  (pg_temp.error_of(pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000003", "quantity": 1}]')) ->> 'detail')::jsonb,
  '[{"field": "items.0.productId", "messages": ["product is not available"]}]'::jsonb,
  'a single unavailable line'
);
select is(pg_temp.order_count()::text, current_setting('test.count'), 'nothing stored when an order fails');

-- Invalid lines --------------------------------------------------------------------------------

select is(
  pg_temp.error_of(pg_temp.order_sql(lines)) - 'detail',
  '{"code": "22023", "message": "INVALID_ITEMS"}'::jsonb,
  'INVALID_ITEMS: ' || why
)
from (values
  ('{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}', 'not an array'),
  ('[]', 'no lines'),
  ((select jsonb_agg(jsonb_build_object('productId', gen_random_uuid(), 'quantity', 1))::text from generate_series(1, 51)), '51 lines'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 0}]', 'quantity 0'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 100}]', 'quantity 100'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1.5}]', 'quantity 1.5'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": "2"}]', 'quantity as a string'),
  ('[{"productId": "borshch", "quantity": 1}]', 'a product id that isn''t a uuid'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1, "price": 1}]', 'a price sent by the client'),
  ('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1},
     {"productId": "68000000-0000-4000-8000-000000000001", "quantity": 2}]', 'a product twice')
) as x (lines, why);

-- Accounts -------------------------------------------------------------------------------------

select is(
  pg_temp.error_of(pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]',
                                     '68000000-0000-4000-8000-0000000000b1')) ->> 'message',
  'ACCOUNT_INACTIVE',
  'a banned account can''t order (never a silent guest order)'
);
select is(
  pg_temp.error_of(pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]',
                                     '68000000-0000-4000-8000-0000000000c1')) ->> 'message',
  'ACCOUNT_INACTIVE',
  'a deleted (unknown) account neither'
);

-- Table checks and limits ----------------------------------------------------------------------

select is(
  pg_temp.error_of($$select public.place_order('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]',
    'Тест', 'po@example.com', '+380671234567', 'delivery', '  ')$$) ->> 'code',
  '23514',
  'delivery without an address: the table check refuses it'
);
select is(
  pg_temp.error_of($$select public.place_order('[{"productId": "68000000-0000-4000-8000-000000000001", "quantity": 1}]',
    'Тест', 'not-an-email', '+380671234567', 'pickup')$$) ->> 'code',
  '23514',
  'an invalid email: the table check refuses it'
);
select is(
  pg_temp.error_of(pg_temp.order_sql('[{"productId": "68000000-0000-4000-8000-000000000004", "quantity": 99}]')) - 'detail',
  '{"code": "22003", "message": "ORDER_TOO_LARGE"}'::jsonb,
  'a total beyond the integer columns: ORDER_TOO_LARGE, not an overflow error'
);

reset role;
select * from finish();
rollback;
