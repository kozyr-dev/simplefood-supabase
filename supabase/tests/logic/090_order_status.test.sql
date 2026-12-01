-- Phase 4: order status transitions (ORDER_TRANSITIONS). Every pair of
-- different statuses: 4 allowed, 8 refused, for every writer (service_role
-- included).
begin;
select plan(14);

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
grant execute on function pg_temp.error_of(text) to service_role;

-- One order per pair, created directly in the "from" status (inserts aren't
-- transitions).
create temp table pairs as
select row_number() over (order by f.s, t.s) as n, f.s as from_status, t.s as to_status,
  (f.s, t.s) in (
    ('new'::public.order_status, 'processing'::public.order_status),
    ('new', 'declined'),
    ('processing', 'completed'),
    ('processing', 'declined')
  ) as allowed
from unnest(enum_range(null::public.order_status)) as f (s)
cross join unnest(enum_range(null::public.order_status)) as t (s)
where f.s <> t.s;

insert into public.customer_order (id, name, email, phone, shipping_method, subtotal, status)
select ('69000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'Статус', 'status@example.com',
  '+380671234567', 'pickup', 100, from_status
from pairs;

-- And a completed order for the "status unchanged" case.
insert into public.customer_order (id, name, email, phone, shipping_method, subtotal, status)
values ('69000000-0000-4000-8000-000000000099', 'Статус', 'status@example.com', '+380671234567', 'pickup', 100, 'completed');

grant select on pairs to service_role;
set local role service_role;

select is(
  pg_temp.error_of(format(
    $$update public.customer_order set status = %L where id = %L$$,
    to_status, ('69000000-0000-4000-8000-' || lpad(n::text, 12, '0'))
  )),
  case when allowed then null else jsonb_build_object(
    'code', '23514',
    'message', 'INVALID_TRANSITION',
    'detail', format('An order can''t go from "%s" to "%s"', from_status, to_status)
  ) end,
  format('%s -> %s: %s', from_status, to_status, case when allowed then 'allowed' else 'refused' end)
)
from pairs
order by n;

select is(
  pg_temp.error_of($$update public.customer_order set status = 'completed', comments = 'x'
                     where id = '69000000-0000-4000-8000-000000000099'$$),
  null,
  'a completed order updated with the same status isn''t a transition'
);

reset role;
select is(
  (select count(*)::int from public.customer_order as o join pairs as p
     on o.id = ('69000000-0000-4000-8000-' || lpad(p.n::text, 12, '0'))::uuid
   where o.status = case when p.allowed then p.to_status else p.from_status end),
  12,
  'allowed moves were applied, refused ones left the status unchanged'
);

select * from finish();
rollback;
