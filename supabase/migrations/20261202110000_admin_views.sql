-- Phase 8: what the admin's lists show beyond the tables' own columns (Nest
-- computed these in its services), the dashboard, and the homepage's
-- protection (Nest's AdminPagesService: never renamed, never deleted).
--
-- Every view is security_invoker (the caller's grants and RLS apply to the
-- base tables) and filters to staff, like phase 4's admin_product and
-- admin_blog_post; admin_user to admins.

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- New columns go at the end: `create or replace view` keeps the old ones.
create or replace view public.admin_blog_post
with (security_invoker = on)
as
select b.*,
  coalesce(
    (select array_agg(bc.category_id order by bc.category_id)
     from public.blog_post_to_category as bc
     where bc.blog_post_id = b.id),
    '{}'
  ) as category_ids,
  -- draft (no date), scheduled (a future date), published (Nest's PublishState)
  case
    when b.published_at is null then 'draft'
    when b.published_at > now() then 'scheduled'
    else 'published'
  end as state
from public.blog_post as b
where (select public.is_staff());

create view public.admin_page
with (security_invoker = on)
as
select p.*,
  case
    when p.published_at is null then 'draft'
    when p.published_at > now() then 'scheduled'
    else 'published'
  end as state,
  (select count(*)::int from public.page_section as s where s.page_id = p.id) as section_count
from public.page as p
where (select public.is_staff());

create view public.admin_menu
with (security_invoker = on)
as
select m.*,
  (select count(*)::int from public.menu_item as i where i.menu_id = m.id) as item_count
from public.menu as m
where (select public.is_staff());

create view public.admin_order
with (security_invoker = on)
as
select o.*,
  (select count(*)::int from public.order_item as i where i.order_id = o.id) as item_count
from public.customer_order as o
where (select public.is_staff());

create view public.admin_contact_message
with (security_invoker = on)
as
select c.*, c.handled_at is not null as handled
from public.contact_submission as c
where (select public.is_staff());

-- Admins only: editors don't manage accounts (Nest's D6).
create view public.admin_user
with (security_invoker = on)
as
select p.*,
  coalesce(p.banned_until > now(), false) as blocked,
  p.email_confirmed_at is not null as email_verified
from public.profiles as p
where (select public.has_role('admin'));

comment on view public.admin_page is 'Admin: pages with state and section_count (staff only).';
comment on view public.admin_menu is 'Admin: menus with item_count (staff only).';
comment on view public.admin_order is 'Admin: orders with item_count (staff only).';
comment on view public.admin_contact_message is 'Admin: contact messages with handled (staff only).';
comment on view public.admin_user is 'Admin: accounts with blocked and email_verified (admins only).';
comment on view public.admin_blog_post is 'Admin: blog posts with category_ids and state (staff only).';

grant select on
  public.admin_page, public.admin_menu, public.admin_order,
  public.admin_contact_message, public.admin_user
to authenticated;

-- ---------------------------------------------------------------------------
-- The dashboard (a port of api/src/dashboard/services/dashboard.service.ts)
-- ---------------------------------------------------------------------------
-- One call for the admin's start page. The shop's day is Kyiv's, wherever
-- the database runs. SECURITY INVOKER: RLS lets staff read every order and
-- message; anyone else is refused before reading.
create function public.admin_dashboard()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv';
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = '42501', detail = 'Staff only';
  end if;

  return jsonb_build_object(
    'ordersByStatus', (
      select jsonb_object_agg(s.status, coalesce(c.n, 0))
      from unnest(enum_range(null::public.order_status)) as s (status)
      left join (
        select o.status, count(*)::int as n from public.customer_order as o group by o.status
      ) as c on c.status = s.status
    ),
    'ordersToday', (select count(*)::int from public.customer_order where created_at >= v_today),
    'ordersLast7Days', (select count(*)::int from public.customer_order where created_at >= now() - interval '7 days'),
    'unhandledMessages', (select count(*)::int from public.contact_submission where handled_at is null),
    'latestOrders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id, 'number', o.number, 'name', o.name, 'status', o.status,
          'subtotal', o.subtotal, 'createdAt', o.created_at
        )
        order by o.created_at desc, o.id desc
      )
      from (
        select * from public.customer_order order by created_at desc, id desc limit 5
      ) as o
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.admin_dashboard() is
  'Admin start page: orders by status, today (Kyiv), last 7 days, unhandled messages, 5 latest orders. Staff only.';

revoke execute on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;

-- ---------------------------------------------------------------------------
-- The homepage stays (Nest: 409 HOME_PAGE; the site's / is the page `home`)
-- ---------------------------------------------------------------------------
create function private.protect_home_page()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.slug = 'home' and tg_op = 'DELETE' then
    raise exception 'HOME_PAGE' using errcode = 'P0001', detail = 'The homepage can''t be deleted';
  end if;
  if old.slug = 'home' and new.slug is distinct from 'home' then
    raise exception 'HOME_PAGE' using errcode = 'P0001', detail = 'The homepage keeps the slug "home"';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger protect_home
  before update of slug or delete on public.page
  for each row execute function private.protect_home_page();
