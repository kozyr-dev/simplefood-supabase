-- Blog: categories, posts and the many-to-many link.
-- Ported from api/src/database/migrations/1793049077819-AddBlog.ts and
-- 1793200278271-AddSeoShareImage.ts, plus `excerpt` (S13).
create table public.blog_category (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name varchar(100) not null,
  slug varchar(100) not null,
  constraint "UQ_blog_category_slug" unique (slug),
  constraint "CHK_blog_category_slug" check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint "CHK_blog_category_name_not_empty" check (name <> '')
);

create table public.blog_post (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug varchar(150) not null,
  title varchar(255) not null,
  text text not null,
  excerpt text,
  published_at timestamptz,
  image_id uuid references public.media (id) on delete set null,
  seo_title varchar(255),
  seo_description varchar(255),
  seo_share_image_id uuid references public.media (id) on delete set null,
  constraint "UQ_blog_post_slug" unique (slug),
  constraint "CHK_blog_post_slug" check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint "CHK_blog_post_title_not_empty" check (title <> ''),
  constraint "CHK_blog_post_text_length" check (char_length(text) between 1 and 100000)
);

comment on column public.blog_post.text is 'Markdown. The site renders it with react-markdown (no raw HTML).';
comment on column public.blog_post.excerpt is 'Plain-text preview for lists, computed from `text` by the admin on save (toExcerpt).';
comment on column public.blog_post.published_at is 'null = draft; in the future = scheduled. Public only when <= now().';

-- Published posts, newest first.
create index "IDX_blog_post_published_at" on public.blog_post (published_at);
create index "IDX_blog_post_image" on public.blog_post (image_id);
create index "IDX_blog_post_seo_share_image" on public.blog_post (seo_share_image_id);

create table public.blog_post_to_category (
  blog_post_id uuid not null references public.blog_post (id) on delete cascade on update cascade,
  category_id uuid not null references public.blog_category (id) on delete cascade on update cascade,
  primary key (blog_post_id, category_id)
);

create index "IDX_blog_post_to_category_category" on public.blog_post_to_category (category_id);

create trigger set_updated_at
  before update on public.blog_category
  for each row execute function extensions.moddatetime(updated_at);
create trigger set_updated_at
  before update on public.blog_post
  for each row execute function extensions.moddatetime(updated_at);

alter table public.blog_category enable row level security;
alter table public.blog_post enable row level security;
alter table public.blog_post_to_category enable row level security;
