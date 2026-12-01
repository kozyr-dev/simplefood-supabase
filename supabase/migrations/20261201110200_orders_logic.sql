-- Phase 4: placing orders and moving them through their statuses.
-- Ports api/src/orders/services/pricing.ts, orders.service.ts (create),
-- dto/create-order.dto.ts and entities/order-status.ts.

-- ---------------------------------------------------------------------------
-- place_order
-- ---------------------------------------------------------------------------
-- Called only by the site's POST /api/orders route handler (S6), with the
-- secret key (service_role): it checks Turnstile and the rate limit first,
-- and takes p_user_id from the verified session (getClaims()), never from
-- the request body. p_user_id is last and defaults to null (a guest), so
-- the generated types make it optional rather than a string that can't be
-- null. SECURITY INVOKER: service_role has every grant and
-- bypasses RLS.
--
-- Prices come from the database, never the client. Every unknown or
-- unavailable line is reported at once (PRODUCTS_UNAVAILABLE, detail = JSON
-- [{field: "items.<i>.productId", messages: [...]}], 0-based as in Nest), so
-- the checkout can point at each. The order and its items are stored
-- together (one call = one transaction) or not at all.
--
-- Errors (message = code; the handler maps them, S7):
--   INVALID_ITEMS (22023)        the lines aren't 1-50 {productId, quantity 1-99}, unique
--   ACCOUNT_INACTIVE (P0001)     p_user_id has no profile or is banned (Nest: 401)
--   PRODUCTS_UNAVAILABLE (P0001) detail: the bad lines as JSON (Nest: 409)
--   ORDER_TOO_LARGE (22003)      a total beyond the integer columns
--   23514                        a table check (e.g. delivery without an address)
--
-- Returns the order as Nest's OrderDto (camelCase), for the emails.
create function public.place_order(
  p_items jsonb,
  p_name text,
  p_email text,
  p_phone text,
  p_shipping_method public.shipping_method,
  p_address text default null,
  p_comments text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_line_count integer;
  v_unavailable jsonb;
  v_subtotal bigint;
  v_order public.customer_order;
begin
  -- 1. The lines: 1-50 objects {productId: uuid, quantity: 1-99}, nothing
  --    else in them (a client-sent price is refused, never trusted), each
  --    product once.
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'INVALID_ITEMS' using errcode = 'invalid_parameter_value', detail = 'items must be an array';
  end if;
  v_line_count := jsonb_array_length(p_items);
  if v_line_count not between 1 and 50 then
    raise exception 'INVALID_ITEMS' using errcode = 'invalid_parameter_value', detail = 'items must have 1 to 50 lines';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as l (line)
    where jsonb_typeof(l.line) is distinct from 'object'
      or exists (select 1 from jsonb_object_keys(l.line) as k where k not in ('productId', 'quantity'))
      or coalesce(l.line ->> 'productId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(l.line -> 'quantity') is distinct from 'number'
      or coalesce(l.line ->> 'quantity', '') !~ '^[1-9][0-9]?$'
  ) then
    raise exception 'INVALID_ITEMS' using errcode = 'invalid_parameter_value',
      detail = 'each line must be {productId: uuid, quantity: 1-99}';
  end if;
  if (select count(distinct lower(l.line ->> 'productId')) from jsonb_array_elements(p_items) as l (line)) <> v_line_count then
    raise exception 'INVALID_ITEMS' using errcode = 'invalid_parameter_value',
      detail = 'items must not list a product twice';
  end if;

  -- 2. A signed-in buyer must still be an active account: never a silent
  --    guest order.
  if p_user_id is not null and not exists (
    select 1 from public.profiles as pr
    where pr.id = p_user_id
      and (pr.banned_until is null or pr.banned_until <= now())
  ) then
    raise exception 'ACCOUNT_INACTIVE' using detail = 'The account is deleted or blocked';
  end if;

  -- 3. Price from the database. The products are locked (FOR SHARE) first,
  --    so a concurrent price or availability change can't slip in between
  --    pricing and inserting.
  perform 1
  from public.product as p
  where p.id in (select (l.line ->> 'productId')::uuid from jsonb_array_elements(p_items) as l (line))
  order by p.id
  for share;

  select jsonb_agg(
           jsonb_build_object(
             'field', format('items.%s.productId', l.n - 1),
             'messages', jsonb_build_array('product is not available')
           )
           order by l.n
         )
  into v_unavailable
  from jsonb_array_elements(p_items) with ordinality as l (line, n)
  left join public.product as p on p.id = (l.line ->> 'productId')::uuid
  where p.id is null or not p.available;

  if v_unavailable is not null then
    raise exception 'PRODUCTS_UNAVAILABLE' using detail = v_unavailable::text,
      hint = 'detail: the unavailable lines, as JSON';
  end if;

  select sum(p.price::bigint * (l.line ->> 'quantity')::integer)
  into v_subtotal
  from jsonb_array_elements(p_items) as l (line)
  join public.product as p on p.id = (l.line ->> 'productId')::uuid;

  if v_subtotal > 2147483647 then
    raise exception 'ORDER_TOO_LARGE' using errcode = 'numeric_value_out_of_range',
      detail = 'The order total is too large';
  end if;

  -- 4. The order and its items. Strings trimmed (Nest's TrimPipe); the
  --    address only for delivery; an empty comment is no comment.
  insert into public.customer_order (
    user_id, name, email, phone, shipping_method, address, comments, status, subtotal
  )
  values (
    p_user_id,
    btrim(p_name),
    btrim(p_email),
    btrim(p_phone),
    p_shipping_method,
    case when p_shipping_method = 'delivery' then nullif(btrim(p_address), '') end,
    nullif(btrim(p_comments), ''),
    'new',
    v_subtotal
  )
  returning * into v_order;

  insert into public.order_item (order_id, position, product_id, title, unit_price, quantity, line_total)
  select v_order.id,
    (l.n - 1)::integer,
    p.id,
    p.title,
    p.price,
    (l.line ->> 'quantity')::integer,
    p.price * (l.line ->> 'quantity')::integer
  from jsonb_array_elements(p_items) with ordinality as l (line, n)
  join public.product as p on p.id = (l.line ->> 'productId')::uuid;

  -- 5. OrderDto.
  return jsonb_build_object(
    'id', v_order.id,
    'number', v_order.number,
    'status', v_order.status,
    'shippingMethod', v_order.shipping_method,
    'name', v_order.name,
    'email', v_order.email,
    'phone', v_order.phone,
    'address', v_order.address,
    'comments', v_order.comments,
    'subtotal', v_order.subtotal,
    'createdAt', v_order.created_at,
    'items', (
      select jsonb_agg(
        jsonb_build_object(
          'productId', i.product_id,
          'title', i.title,
          'unitPrice', i.unit_price,
          'quantity', i.quantity,
          'lineTotal', i.line_total
        )
        order by i.position
      )
      from public.order_item as i
      where i.order_id = v_order.id
    )
  );
end;
$$;

comment on function public.place_order(jsonb, text, text, text, public.shipping_method, text, text, uuid) is
  'service_role only (the site''s POST /api/orders): prices the cart from the database and stores the order. Returns the order (Nest''s OrderDto).';

grant execute on function public.place_order(jsonb, text, text, text, public.shipping_method, text, text, uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- Status transitions
-- ---------------------------------------------------------------------------
-- ORDER_TRANSITIONS: new -> processing -> completed, and declined from
-- either of the first two; declined and completed are final. For every
-- writer, service_role included.
--
-- Concurrency: the row lock makes the second of two simultaneous updates
-- see the first one's status as OLD, but it still succeeds if its move is
-- valid from there (new->processing, then "new->declined" runs as
-- processing->declined). Nest answered that with 409 ORDER_STATUS_CHANGED;
-- the admin keeps it by updating only `where status = <the status it
-- loaded>` (phase 8).
create function private.check_order_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not (
    (old.status = 'new' and new.status in ('processing', 'declined'))
    or (old.status = 'processing' and new.status in ('completed', 'declined'))
  ) then
    raise exception 'INVALID_TRANSITION'
      using errcode = 'check_violation',
            detail = format('An order can''t go from "%s" to "%s"', old.status, new.status);
  end if;
  return new;
end;
$$;

create trigger check_status
  before update of status on public.customer_order
  for each row
  when (old.status is distinct from new.status)
  execute function private.check_order_status();
