-- Phase 4: what the admin needs beyond plain table writes: reordering
-- (D9; a port of api/src/content/services/ordering.ts applyOrder) and
-- product/post categories (admin-products.service.ts,
-- admin-blog-posts.service.ts), plus read views with the category ids.
--
-- All SECURITY INVOKER, executable by authenticated: RLS applies, and each
-- function first refuses non-staff with FORBIDDEN (RLS alone would refuse
-- silently, 0 rows).
--
-- Errors: FORBIDDEN (42501), ORDER_MISMATCH (P0001: the list changed since
-- the admin loaded it), NOT_FOUND (P0002), 23503 (an unknown category id).

-- ---------------------------------------------------------------------------
-- Reordering
-- ---------------------------------------------------------------------------
-- Each sets `position` 0, 1, 2... in the order of p_ids, for the rows of one
-- scope. p_ids must be exactly those rows (no missing, extra, foreign or
-- duplicate ids), else ORDER_MISMATCH and nothing changes. The scope's rows
-- are locked in id order first, so two reorders of one list queue up
-- instead of deadlocking.

create function public.reorder_page_sections(p_page_id uuid, p_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_current uuid[];
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege', detail = 'Only staff can reorder';
  end if;

  select coalesce(array_agg(s.id order by s.id), '{}')
  into v_current
  from (
    select id from public.page_section where page_id = p_page_id order by id for update
  ) as s;

  if coalesce((select array_agg(x order by x) from unnest(p_ids) as x), '{}') is distinct from v_current then
    raise exception 'ORDER_MISMATCH' using detail = 'The list has changed; reload it and try again';
  end if;

  update public.page_section as s
  set position = (o.n - 1)::integer
  from unnest(p_ids) with ordinality as o (id, n)
  where s.id = o.id;
end;
$$;

create function public.reorder_menu_items(p_menu_id uuid, p_group public.menu_item_group, p_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_current uuid[];
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege', detail = 'Only staff can reorder';
  end if;

  select coalesce(array_agg(i.id order by i.id), '{}')
  into v_current
  from (
    select id from public.menu_item
    where menu_id = p_menu_id and item_group = p_group
    order by id
    for update
  ) as i;

  if coalesce((select array_agg(x order by x) from unnest(p_ids) as x), '{}') is distinct from v_current then
    raise exception 'ORDER_MISMATCH' using detail = 'The list has changed; reload it and try again';
  end if;

  update public.menu_item as i
  set position = (o.n - 1)::integer
  from unnest(p_ids) with ordinality as o (id, n)
  where i.id = o.id;
end;
$$;

create function public.reorder_product_categories(p_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_current uuid[];
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege', detail = 'Only staff can reorder';
  end if;

  select coalesce(array_agg(c.id order by c.id), '{}')
  into v_current
  from (select id from public.product_category order by id for update) as c;

  if coalesce((select array_agg(x order by x) from unnest(p_ids) as x), '{}') is distinct from v_current then
    raise exception 'ORDER_MISMATCH' using detail = 'The list has changed; reload it and try again';
  end if;

  update public.product_category as c
  set position = (o.n - 1)::integer
  from unnest(p_ids) with ordinality as o (id, n)
  where c.id = o.id;
end;
$$;

grant execute on function
  public.reorder_page_sections(uuid, uuid[]),
  public.reorder_menu_items(uuid, public.menu_item_group, uuid[]),
  public.reorder_product_categories(uuid[])
to authenticated;

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
-- Replace the item's set of categories with exactly p_category_ids (an
-- empty array clears it; duplicates count once).

create function public.set_product_categories(p_product_id uuid, p_category_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege', detail = 'Only staff can change categories';
  end if;
  if not exists (select 1 from public.product where id = p_product_id) then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found', detail = 'Product not found';
  end if;

  delete from public.product_to_category
  where product_id = p_product_id
    and category_id <> all (coalesce(p_category_ids, '{}'));

  insert into public.product_to_category (product_id, category_id)
  select distinct p_product_id, c from unnest(p_category_ids) as c
  on conflict do nothing;
end;
$$;

create function public.set_blog_post_categories(p_post_id uuid, p_category_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = 'insufficient_privilege', detail = 'Only staff can change categories';
  end if;
  if not exists (select 1 from public.blog_post where id = p_post_id) then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found', detail = 'Post not found';
  end if;

  delete from public.blog_post_to_category
  where blog_post_id = p_post_id
    and category_id <> all (coalesce(p_category_ids, '{}'));

  insert into public.blog_post_to_category (blog_post_id, category_id)
  select distinct p_post_id, c from unnest(p_category_ids) as c
  on conflict do nothing;
end;
$$;

grant execute on function
  public.set_product_categories(uuid, uuid[]),
  public.set_blog_post_categories(uuid, uuid[])
to authenticated;

-- ---------------------------------------------------------------------------
-- Admin read views
-- ---------------------------------------------------------------------------
-- The table's columns plus `category_ids`, for the admin's lists and forms.
-- security_invoker: the caller's grants and RLS apply to the base tables.
-- Staff only (the where clause), though the data is public anyway.

create view public.admin_product
with (security_invoker = on)
as
select p.*,
  coalesce(
    (select array_agg(pc.category_id order by pc.category_id)
     from public.product_to_category as pc
     where pc.product_id = p.id),
    '{}'
  ) as category_ids
from public.product as p
where (select public.is_staff());

create view public.admin_blog_post
with (security_invoker = on)
as
select b.*,
  coalesce(
    (select array_agg(bc.category_id order by bc.category_id)
     from public.blog_post_to_category as bc
     where bc.blog_post_id = b.id),
    '{}'
  ) as category_ids
from public.blog_post as b
where (select public.is_staff());

comment on view public.admin_product is 'Admin: products with category_ids (staff only).';
comment on view public.admin_blog_post is 'Admin: blog posts with category_ids (staff only).';

grant select on public.admin_product, public.admin_blog_post to authenticated;
