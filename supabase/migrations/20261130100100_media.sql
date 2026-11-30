-- Media library: metadata of the images in the Storage bucket `media` (S10).
-- Ported from api/src/database/migrations/1792695030124-AddMedia.ts and
-- 1794326443060-AddMediaName.ts, with two changes:
--   - `url` (/uploads/<file>) becomes `path`, the object key in the bucket;
--     the site builds the public URL from it.
--   - `formats` (Strapi-style resized copies) is gone: next/image makes the
--     sizes, and Storage image transforms aren't on the Free plan.
create table public.media (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  path text not null,
  name varchar(255) not null,
  mime varchar(100) not null,
  size integer not null,
  width integer,
  height integer,
  alt text,
  folder varchar(255),
  constraint "UQ_media_path" unique (path),
  constraint "CHK_media_size_non_negative" check (size >= 0),
  constraint "CHK_media_width_positive" check (width is null or width > 0),
  constraint "CHK_media_height_positive" check (height is null or height > 0),
  constraint "CHK_media_name_not_empty" check (name <> ''),
  constraint "CHK_media_folder" check (folder is null or folder ~ '^[a-z0-9][a-z0-9-]{0,49}$')
);

comment on table public.media is 'Images in the Storage bucket "media". Deleting a row leaves references as null.';
comment on column public.media.path is 'Object key inside the "media" bucket, e.g. "2026/11/3f2a….jpg".';
comment on column public.media.name is 'The uploader''s file name, shown in the admin.';
comment on column public.media.size is 'Bytes.';

create trigger set_updated_at
  before update on public.media
  for each row execute function extensions.moddatetime(updated_at);

-- Deny everything through the API until phase 3 adds the policies.
alter table public.media enable row level security;
