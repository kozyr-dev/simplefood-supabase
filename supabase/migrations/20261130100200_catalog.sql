-- Catalog: product categories, products and the many-to-many link.
-- Ported from api/src/database/migrations/1792764906842-AddCatalog.ts.
-- Prices are integers in kopiykas (exact sums).
create table public.product_category (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name varchar(100) not null,
  slug varchar(100) not null,
  position integer not null default 0,
  constraint "UQ_product_category_slug" unique (slug),
  constraint "CHK_product_category_slug" check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint "CHK_product_category_name_not_empty" check (name <> ''),
  constraint "CHK_product_category_position" check (position between 0 and 100000)
);

comment on column public.product_category.position is 'Display order, ascending; ties break by id.';

create table public.product (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug varchar(150) not null,
  title varchar(255) not null,
  description text,
  price integer not null,
  weight integer,
  calories integer,
  available boolean not null default true,
  featured boolean not null default false,
  favorite boolean not null default false,
  image_id uuid references public.media (id) on delete set null,
  constraint "UQ_product_slug" unique (slug),
  constraint "CHK_product_price_non_negative" check (price >= 0),
  constraint "CHK_product_weight_positive" check (weight is null or weight > 0),
  constraint "CHK_product_calories_non_negative" check (calories is null or calories >= 0),
  constraint "CHK_product_slug" check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint "CHK_product_title_not_empty" check (title <> ''),
  -- Upper limits from the admin DTOs (MAX_PRICE = 1 000 000 UAH).
  constraint "CHK_product_price_max" check (price <= 100000000),
  constraint "CHK_product_weight_max" check (weight <= 100000),
  constraint "CHK_product_calories_max" check (calories <= 100000)
);

comment on column public.product.description is 'HTML from staff; the site sanitizes it when rendering (S11).';
comment on column public.product.price is 'Kopiykas (1 UAH = 100).';
comment on column public.product.weight is 'Grams.';
comment on column public.product.available is 'Unavailable products are hidden from the public and refused at checkout.';

-- Foreign keys aren't indexed automatically; deleting a media row has to
-- find the products that use it.
create index "IDX_product_image" on public.product (image_id);

create table public.product_to_category (
  product_id uuid not null references public.product (id) on delete cascade on update cascade,
  category_id uuid not null references public.product_category (id) on delete cascade on update cascade,
  primary key (product_id, category_id)
);

-- The primary key already serves lookups by product_id; category_id needs
-- its own index ("products in category X").
create index "IDX_product_to_category_category" on public.product_to_category (category_id);

create trigger set_updated_at
  before update on public.product_category
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.product
  for each row execute function extensions.moddatetime(updated_at);

alter table public.product_category enable row level security;
alter table public.product enable row level security;
alter table public.product_to_category enable row level security;
