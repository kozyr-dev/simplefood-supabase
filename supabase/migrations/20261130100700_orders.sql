-- Orders and their items. Ported from
-- api/src/database/migrations/1793978116349-AddOrders.ts.
-- Not `order`: ORDER is a reserved SQL word.
--
-- Prices are copied into the items when the order is placed (phase 4:
-- place_order), so an order never changes when a product's price or title
-- does. The checks repeat the server rules for writers that skip them (the
-- data import).
create type public.shipping_method as enum ('delivery', 'pickup');
create type public.order_status as enum ('new', 'processing', 'declined', 'completed');

create table public.customer_order (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- "Order 42" for people. GENERATED ALWAYS: nobody can renumber an order
  -- (the import uses OVERRIDING SYSTEM VALUE, then moves the sequence on).
  number integer generated always as identity,
  -- The signed-in customer who placed it; null for a guest. Deleting the
  -- account keeps the order for the shop's records.
  user_id uuid references public.profiles (id) on delete set null,
  name varchar(100) not null,
  email varchar(254) not null,
  phone varchar(30) not null,
  address varchar(500),
  shipping_method public.shipping_method not null,
  comments varchar(1000),
  status public.order_status not null default 'new',
  subtotal integer not null,
  legacy_dishes_text text,
  constraint "UQ_customer_order_number" unique (number),
  constraint "CHK_customer_order_subtotal_non_negative" check (subtotal >= 0),
  constraint "CHK_customer_order_email" check (position('@' in email) > 1),
  constraint "CHK_customer_order_delivery_address" check (shipping_method <> 'delivery' or address is not null),
  constraint "CHK_customer_order_name_not_empty" check (name <> ''),
  constraint "CHK_customer_order_phone" check (phone ~ '^\+?[0-9[:space:]()-]{7,20}$')
);

comment on column public.customer_order.subtotal is 'Sum of the items'' line totals, in kopiykas. No delivery fee yet.';
comment on column public.customer_order.status is 'new -> processing -> completed; declined from new or processing (trigger in phase 4).';
comment on column public.customer_order.legacy_dishes_text is 'Orders migrated from Strapi only: their free-text dish list. They have no items.';

-- "My orders", newest first; also serves the foreign key.
create index "IDX_customer_order_user_created" on public.customer_order (user_id, created_at, id);

create table public.order_item (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  order_id uuid not null references public.customer_order (id) on delete cascade,
  position smallint not null,
  -- The product it was; null once that product is deleted.
  product_id uuid references public.product (id) on delete set null,
  title varchar(255) not null,
  unit_price integer not null,
  quantity integer not null,
  line_total integer not null,
  constraint "UQ_order_item_position" unique (order_id, position),
  constraint "CHK_order_item_quantity_positive" check (quantity > 0),
  constraint "CHK_order_item_unit_price_non_negative" check (unit_price >= 0),
  constraint "CHK_order_item_line_total" check (line_total = unit_price * quantity)
);

comment on column public.order_item.title is 'Snapshot of the product title when ordered.';
comment on column public.order_item.unit_price is 'Snapshot of the product price when ordered, in kopiykas.';

create index "IDX_order_item_product" on public.order_item (product_id);

create trigger set_updated_at
  before update on public.customer_order
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.order_item
  for each row execute function extensions.moddatetime(updated_at);

alter table public.customer_order enable row level security;
alter table public.order_item enable row level security;
