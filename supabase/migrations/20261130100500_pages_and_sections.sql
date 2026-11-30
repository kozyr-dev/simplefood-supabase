-- Pages and their sections (the page builder).
-- Ported from api/src/database/migrations/1793200186978-AddPages.ts and
-- 1793200278271-AddSeoShareImage.ts. The per-type rules of
-- api/src/content/entities/section-data.ts (validateSectionData) become JSON
-- Schemas checked by a trigger on every write (S12).
create type public.page_section_type as enum (
  'image-banner',
  'products',
  'benefits',
  'articles',
  'image-gallery',
  'video',
  'news',
  'content',
  'contact',
  'promo'
);

create table public.page (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug varchar(150) not null,
  title varchar(255) not null,
  published_at timestamptz,
  seo_title varchar(255),
  seo_description varchar(255),
  seo_share_image_id uuid references public.media (id) on delete set null,
  constraint "UQ_page_slug" unique (slug),
  constraint "CHK_page_slug" check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint "CHK_page_title_not_empty" check (title <> '')
);

comment on table public.page is 'CMS pages. The homepage is the page with slug "home".';
comment on column public.page.published_at is 'null = draft; in the future = scheduled. Public only when <= now().';

create index "IDX_page_seo_share_image" on public.page (seo_share_image_id);

create table public.page_section (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  page_id uuid not null references public.page (id) on delete cascade,
  position integer not null default 0,
  type public.page_section_type not null,
  data jsonb not null,
  constraint "CHK_page_section_data_object" check (jsonb_typeof(data) = 'object')
);

comment on column public.page_section.position is 'Order on the page, ascending; ties break by id (a reorder may briefly share positions).';
comment on column public.page_section.data is
  'Per-type fields, camelCase (shape: private.section_data_schema). References are ids (imageId, productIds, ...) without foreign keys, resolved on read; a deleted row drops out.';

-- A page's sections in display order.
create index "IDX_page_section_page" on public.page_section (page_id, position);

create trigger set_updated_at
  before update on public.page
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.page_section
  for each row execute function extensions.moddatetime(updated_at);

alter table public.page enable row level security;
alter table public.page_section enable row level security;

-- ---------------------------------------------------------------------------
-- Section data validation
-- ---------------------------------------------------------------------------

-- `schema` or null. class-validator's @IsOptional() accepted null as well as
-- a missing key, and react-admin sends null for a cleared field.
-- Adds "null" to the schema's `type` or `enum` instead of wrapping it in
-- `anyOf`: a failing value then gets the specific error ('"red" does not
-- match "^#[0-9a-fA-F]{6}$"'), not "not valid under any of the schemas".
-- Type-specific keywords (pattern, maxLength, required, items) don't apply
-- to null, so null passes them.
create function private.nullable(schema jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when schema ? 'enum' then
      jsonb_set(schema, '{enum}', (schema -> 'enum') || 'null'::jsonb)
    when jsonb_typeof(schema -> 'type') = 'string' then
      jsonb_set(schema, '{type}', jsonb_build_array(schema ->> 'type', 'null'))
    else
      jsonb_build_object('anyOf', jsonb_build_array(schema, '{"type": "null"}'::jsonb))
  end;
$$;

-- The JSON Schema of one section type's `data`. Mirrors the classes in
-- api/src/content/entities/section-data.ts:
--   - unknown keys are refused (forbidNonWhitelisted)
--   - optional keys may be missing or null (@IsOptional)
--   - products: `categoryId` is required for source "category", a non-empty
--     `productIds` for source "selected" (@ValidateIf)
-- Ids are matched with a pattern, not `format: uuid`: format assertions are
-- off by default in recent JSON Schema drafts.
create function private.section_data_schema(section_type public.page_section_type)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  uuid_s constant jsonb :=
    '{"type": "string", "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}'::jsonb;
  uuids_s constant jsonb := jsonb_build_object('type', 'array', 'items', uuid_s);
  title_s constant jsonb := '{"type": "string", "maxLength": 255}'::jsonb;
  string_s constant jsonb := '{"type": "string"}'::jsonb;
  boolean_s constant jsonb := '{"type": "boolean"}'::jsonb;
  -- ANCHOR_ID, CLASS_NAMES and HEX_COLOR from section-data.ts (ASCII \w).
  anchor_s constant jsonb := '{"type": "string", "maxLength": 100, "pattern": "^[A-Za-z][A-Za-z0-9_-]*$"}'::jsonb;
  class_s constant jsonb := '{"type": "string", "maxLength": 100, "pattern": "^[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$"}'::jsonb;
  color_s constant jsonb := '{"type": "string", "pattern": "^#[0-9a-fA-F]{6}$"}'::jsonb;
  -- @IsUrl({ protocols: ['https'], require_protocol: true }), approximated.
  https_s constant jsonb := '{"type": "string", "maxLength": 500, "pattern": "^https://[^\\s/?#]+\\.[^\\s]+$"}'::jsonb;
  button_s constant jsonb := '{
    "type": "object",
    "additionalProperties": false,
    "required": ["text", "url"],
    "properties": {
      "text": {"type": "string", "maxLength": 100},
      "url": {"type": "string", "maxLength": 500}
    }
  }'::jsonb;
  item_s jsonb;
  props jsonb;
  extra jsonb := '{}'::jsonb;
begin
  item_s := jsonb_build_object(
    'type', 'object',
    'additionalProperties', false,
    'properties', jsonb_build_object(
      'title', private.nullable(title_s),
      'text', private.nullable(string_s),
      'iconId', private.nullable(uuid_s)
    )
  );

  case section_type
    when 'image-banner' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'text', private.nullable(string_s),
        'button', private.nullable(button_s),
        'imageId', private.nullable(uuid_s),
        'backgroundColor', private.nullable(color_s)
      );
    when 'products' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'source', '{"enum": ["featured", "favorite", "category", "selected"]}'::jsonb,
        'categoryId', private.nullable(uuid_s),
        'productIds', private.nullable(uuids_s),
        'layout', private.nullable('{"enum": ["slider", "grid"]}'::jsonb),
        'anchorId', private.nullable(anchor_s),
        'className', private.nullable(class_s)
      );
      extra := jsonb_build_object(
        'required', jsonb_build_array('source'),
        'allOf', jsonb_build_array(
          jsonb_build_object(
            'if', '{"required": ["source"], "properties": {"source": {"const": "category"}}}'::jsonb,
            'then', jsonb_build_object(
              'required', jsonb_build_array('categoryId'),
              'properties', jsonb_build_object('categoryId', uuid_s)
            )
          ),
          jsonb_build_object(
            'if', '{"required": ["source"], "properties": {"source": {"const": "selected"}}}'::jsonb,
            'then', jsonb_build_object(
              'required', jsonb_build_array('productIds'),
              'properties', jsonb_build_object('productIds', uuids_s || '{"minItems": 1}'::jsonb)
            )
          )
        )
      );
    when 'benefits' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'button', private.nullable(button_s),
        'items', private.nullable(jsonb_build_object('type', 'array', 'items', item_s))
      );
    when 'articles' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'button', private.nullable(button_s),
        'items', private.nullable(jsonb_build_object('type', 'array', 'items', item_s)),
        'anchorId', private.nullable(anchor_s),
        'className', private.nullable(class_s)
      );
    when 'image-gallery' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'imageIds', private.nullable(uuids_s)
      );
    when 'video' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'description', private.nullable(string_s),
        'videoUrl', private.nullable(https_s),
        'placeholderImageId', private.nullable(uuid_s)
      );
    when 'news' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'layout', private.nullable('{"enum": ["slider", "list"]}'::jsonb),
        'blogCategoryId', private.nullable(uuid_s)
      );
    when 'content' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'content', private.nullable(string_s),
        'button', private.nullable(button_s),
        'imageId', private.nullable(uuid_s),
        'embedCode', private.nullable(string_s)
      );
    when 'contact' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'content', private.nullable(string_s),
        'secondaryContent', private.nullable(string_s),
        'mapEmbedCode', private.nullable(string_s),
        'showForm', private.nullable(boolean_s),
        'formTitle', private.nullable(title_s)
      );
    when 'promo' then
      props := jsonb_build_object(
        'title', private.nullable(title_s),
        'text', private.nullable(string_s),
        'button', private.nullable(button_s),
        'iconId', private.nullable(uuid_s),
        'imageId', private.nullable(uuid_s),
        'invertLayout', private.nullable(boolean_s)
      );
  end case;

  return jsonb_build_object(
    'type', 'object',
    'additionalProperties', false,
    'properties', props
  ) || extra;
end;
$$;

comment on function private.section_data_schema(public.page_section_type) is
  'JSON Schema of page_section.data for one type. Port of api/src/content/entities/section-data.ts; keep the admin forms in sync.';

-- Refuses invalid section data with SQLSTATE 23514 (check_violation) and
-- the failing fields in DETAIL, so the admin can show what's wrong; a plain
-- CHECK constraint would only name itself. SECURITY DEFINER: editors write
-- sections, and they have no USAGE on schema `private`.
create function private.validate_page_section_data()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  schema json := private.section_data_schema(new.type)::json;
begin
  if extensions.jsonb_matches_schema(schema, new.data) then
    return new;
  end if;

  raise exception 'Invalid "%" section data', new.type
    using errcode = 'check_violation',
          detail = array_to_string(extensions.jsonschema_validation_errors(schema, new.data::json), '; '),
          hint = 'See private.section_data_schema(type) for the allowed fields.';
end;
$$;

create trigger validate_data
  before insert or update of type, data on public.page_section
  for each row execute function private.validate_page_section_data();
