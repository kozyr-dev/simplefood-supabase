-- Phase 4: get_page(slug), the page builder's read side. A port of
-- PagesService.findBySlug, SectionReferencesService and page.mappers.ts
-- (api/src/content/): the page, its SEO and its sections in display order,
-- every reference resolved, in the same JSON shape (camelCase) as Nest's
-- PageDto, so the site's mapper stays thin. One difference: media objects
-- carry `path` (the Storage key) instead of `url` and `formats`; the site
-- builds the public URL (S10).
--
-- Published pages and available products only, *also for staff*: the site
-- calls this with the visitor's cookies, and an editor browsing the site
-- must not get drafts (nor Next cache them for everyone). Same input, same
-- answer, whoever asks. RLS still applies (SECURITY INVOKER).
--
-- Unknown, draft or scheduled slug: null (the site's 404; unpublished slugs
-- aren't revealed).
--
-- One statement: each kind of referenced row (media, products, blog
-- categories) is loaded once, however many sections the page has. Stored
-- references are ids without foreign keys: a missing single reference
-- becomes null, a missing list entry is left out.
create function public.get_page(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with
  pg as (
    select p.*
    from public.page as p
    where p.slug = p_slug
      and p.published_at <= now()
  ),
  -- jsonb_strip_nulls: a key set to null reads the same as a missing key
  -- (both are allowed, see private.section_data_schema).
  sections as (
    select s.id, s.position, s.type, jsonb_strip_nulls(s.data) as data
    from public.page_section as s
    join pg on s.page_id = pg.id
  ),

  -- Products any section can show (available only).
  wanted_products as (
    select (ids.id)::uuid as id
    from sections as s,
      jsonb_array_elements_text(s.data -> 'productIds') as ids (id)
    where s.type = 'products' and s.data ->> 'source' = 'selected'
    union
    select pc.product_id
    from sections as s
    join public.product_to_category as pc on pc.category_id = (s.data ->> 'categoryId')::uuid
    where s.type = 'products' and s.data ->> 'source' = 'category'
    union
    select p.id
    from public.product as p
    where p.featured
      and exists (select 1 from sections as s where s.type = 'products' and s.data ->> 'source' = 'featured')
    union
    select p.id
    from public.product as p
    where p.favorite
      and exists (select 1 from sections as s where s.type = 'products' and s.data ->> 'source' = 'favorite')
  ),

  -- Every media item the page shows: section fields, the SEO share image,
  -- and the products' images.
  media_ids as (
    select (v #>> '{}')::uuid as id
    from sections as s
    cross join lateral (values
      ('$.imageId'::jsonpath),
      ('$.iconId'),
      ('$.placeholderImageId'),
      ('$.imageIds[*]'),
      ('$.items[*].iconId')
    ) as paths (path)
    cross join lateral jsonb_path_query(s.data, paths.path) as v
    union
    select pg.seo_share_image_id from pg
    union
    select p.image_id
    from public.product as p
    where p.id in (select id from wanted_products)
  ),
  media_json as (
    select m.id,
      jsonb_build_object(
        'id', m.id,
        'path', m.path,
        'alt', m.alt,
        'width', m.width,
        'height', m.height
      ) as j
    from public.media as m
    where m.id in (select id from media_ids)
  ),

  -- ProductDto: categories by position, then name.
  products as (
    select p.id, p.title, p.featured, p.favorite,
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'title', p.title,
        'description', p.description,
        'price', p.price,
        'weight', p.weight,
        'calories', p.calories,
        'available', p.available,
        'featured', p.featured,
        'favorite', p.favorite,
        'image', (select mj.j from media_json as mj where mj.id = p.image_id),
        'categories', coalesce((
          select jsonb_agg(
            jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug)
            order by c.position, c.name
          )
          from public.product_to_category as pc
          join public.product_category as c on c.id = pc.category_id
          where pc.product_id = p.id
        ), '[]'::jsonb)
      ) as j
    from public.product as p
    where p.available
      and p.id in (select id from wanted_products)
  ),

  blog_categories as (
    select c.id, jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) as j
    from public.blog_category as c
    where c.id in (
      select (s.data ->> 'blogCategoryId')::uuid from sections as s where s.type = 'news'
    )
  ),

  section_json as (
    select s.id, s.position,
      jsonb_build_object('id', s.id, 'type', s.type, 'title', s.data -> 'title')
      || case s.type
        when 'image-banner' then jsonb_build_object(
          'text', s.data -> 'text',
          'button', s.data -> 'button',
          'image', (select mj.j from media_json as mj where mj.id = (s.data ->> 'imageId')::uuid),
          'backgroundColor', s.data -> 'backgroundColor'
        )
        when 'products' then jsonb_build_object(
          'source', s.data -> 'source',
          'layout', coalesce(s.data -> 'layout', '"slider"'::jsonb),
          'products', coalesce(case s.data ->> 'source'
            -- The editor's order; missing and unavailable products left out.
            when 'selected' then (
              select jsonb_agg(p.j order by ids.n)
              from jsonb_array_elements_text(s.data -> 'productIds') with ordinality as ids (id, n)
              join products as p on p.id = (ids.id)::uuid
            )
            when 'category' then (
              select jsonb_agg(p.j order by p.title, p.id)
              from products as p
              join public.product_to_category as pc on pc.product_id = p.id
              where pc.category_id = (s.data ->> 'categoryId')::uuid
            )
            when 'featured' then (
              select jsonb_agg(p.j order by p.title, p.id) from products as p where p.featured
            )
            when 'favorite' then (
              select jsonb_agg(p.j order by p.title, p.id) from products as p where p.favorite
            )
          end, '[]'::jsonb),
          'anchorId', s.data -> 'anchorId',
          'className', s.data -> 'className'
        )
        when 'benefits' then jsonb_build_object(
          'button', s.data -> 'button',
          'items', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'title', it.item -> 'title',
                'text', it.item -> 'text',
                'icon', (select mj.j from media_json as mj where mj.id = (it.item ->> 'iconId')::uuid)
              )
              order by it.n
            )
            from jsonb_array_elements(s.data -> 'items') with ordinality as it (item, n)
          ), '[]'::jsonb)
        )
        when 'articles' then jsonb_build_object(
          'button', s.data -> 'button',
          'items', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'title', it.item -> 'title',
                'text', it.item -> 'text',
                'icon', (select mj.j from media_json as mj where mj.id = (it.item ->> 'iconId')::uuid)
              )
              order by it.n
            )
            from jsonb_array_elements(s.data -> 'items') with ordinality as it (item, n)
          ), '[]'::jsonb),
          'anchorId', s.data -> 'anchorId',
          'className', s.data -> 'className'
        )
        when 'image-gallery' then jsonb_build_object(
          'images', coalesce((
            select jsonb_agg(mj.j order by ids.n)
            from jsonb_array_elements_text(s.data -> 'imageIds') with ordinality as ids (id, n)
            join media_json as mj on mj.id = (ids.id)::uuid
          ), '[]'::jsonb)
        )
        when 'video' then jsonb_build_object(
          'description', s.data -> 'description',
          'videoUrl', s.data -> 'videoUrl',
          'placeholderImage', (select mj.j from media_json as mj where mj.id = (s.data ->> 'placeholderImageId')::uuid)
        )
        when 'news' then jsonb_build_object(
          'layout', coalesce(s.data -> 'layout', '"slider"'::jsonb),
          'blogCategory', (select bc.j from blog_categories as bc where bc.id = (s.data ->> 'blogCategoryId')::uuid)
        )
        when 'content' then jsonb_build_object(
          'content', s.data -> 'content',
          'button', s.data -> 'button',
          'image', (select mj.j from media_json as mj where mj.id = (s.data ->> 'imageId')::uuid),
          'embedCode', s.data -> 'embedCode'
        )
        when 'contact' then jsonb_build_object(
          'content', s.data -> 'content',
          'secondaryContent', s.data -> 'secondaryContent',
          'mapEmbedCode', s.data -> 'mapEmbedCode',
          'showForm', coalesce(s.data -> 'showForm', 'false'::jsonb),
          'formTitle', s.data -> 'formTitle'
        )
        when 'promo' then jsonb_build_object(
          'text', s.data -> 'text',
          'button', s.data -> 'button',
          'icon', (select mj.j from media_json as mj where mj.id = (s.data ->> 'iconId')::uuid),
          'image', (select mj.j from media_json as mj where mj.id = (s.data ->> 'imageId')::uuid),
          'invertLayout', coalesce(s.data -> 'invertLayout', 'false'::jsonb)
        )
      end as j
    from sections as s
  )

  select jsonb_build_object(
    'id', pg.id,
    'slug', pg.slug,
    'title', pg.title,
    'seo', jsonb_build_object(
      'title', pg.seo_title,
      'description', pg.seo_description,
      'shareImage', (select mj.j from media_json as mj where mj.id = pg.seo_share_image_id)
    ),
    'sections', coalesce(
      (select jsonb_agg(sj.j order by sj.position, sj.id) from section_json as sj),
      '[]'::jsonb
    )
  )
  from pg;
$$;

comment on function public.get_page(text) is
  'A published page with its sections resolved (Nest''s PageDto shape; media carry `path`). null for an unknown, draft or scheduled slug, whoever asks.';

grant execute on function public.get_page(text) to anon, authenticated;
