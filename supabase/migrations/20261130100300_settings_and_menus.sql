-- Site settings (a single row) and the three menus.
-- Ported from api/src/database/migrations/1793019631235-AddSettingsAndMenus.ts
-- and 1793200278271-AddSeoShareImage.ts (seo_share_image_id).
create type public.menu_key as enum ('header', 'footer', 'dropdown');
create type public.menu_item_group as enum ('main', 'list');

create table public.menu (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  key public.menu_key not null,
  constraint "UQ_menu_key" unique (key)
);

create table public.menu_item (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  menu_id uuid not null references public.menu (id) on delete cascade,
  title varchar(100) not null,
  link varchar(500) not null,
  class_name varchar(100),
  -- Not `group`: GROUP is a reserved SQL word.
  item_group public.menu_item_group not null default 'main',
  position integer not null default 0,
  constraint "CHK_menu_item_title_not_empty" check (title <> ''),
  -- Rendered as href: no script or data URLs.
  constraint "CHK_menu_item_link" check (link <> '' and link !~* '^\s*(javascript|data|vbscript):'),
  constraint "CHK_menu_item_class_name" check (class_name is null or class_name ~ '^[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$')
);

comment on column public.menu_item.item_group is 'Dropdown menu only: "main" items vs. the "list" column.';

-- A menu's items in display order.
create index "IDX_menu_item_menu" on public.menu_item (menu_id, position);

create table public.site_settings (
  id smallint primary key default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  site_name varchar(100) not null,
  phone varchar(50),
  address text,
  working_hours varchar(255),
  taking_orders_hours varchar(255),
  facebook text,
  instagram text,
  seo_title varchar(255),
  seo_description varchar(255),
  seo_share_image_id uuid references public.media (id) on delete set null,
  constraint "CHK_site_settings_single_row" check (id = 1),
  constraint "CHK_site_settings_site_name_not_empty" check (site_name <> ''),
  -- Rendered as href: https URLs only.
  constraint "CHK_site_settings_facebook" check (facebook is null or facebook ~ '^https://[^\s/?#]+\.\S+$'),
  constraint "CHK_site_settings_instagram" check (instagram is null or instagram ~ '^https://[^\s/?#]+\.\S+$')
);

comment on table public.site_settings is 'Exactly one row (id = 1).';

create index "IDX_site_settings_seo_share_image" on public.site_settings (seo_share_image_id);

create trigger set_updated_at
  before update on public.menu
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.menu_item
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.site_settings
  for each row execute function extensions.moddatetime(updated_at);

alter table public.menu enable row level security;
alter table public.menu_item enable row level security;
alter table public.site_settings enable row level security;
