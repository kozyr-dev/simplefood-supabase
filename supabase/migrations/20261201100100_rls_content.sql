-- Phase 3: RLS for the public content (catalog, blog, pages, menus,
-- settings, media). Everyone reads what's published; staff read and write
-- everything.
--
-- Style (Supabase's RLS recommendations):
--   - always `to anon` / `to authenticated`
--   - `(select public.is_staff())`: evaluated once per statement, not per row
--   - one policy per table, operation and role (permissive policies are
--     OR-ed, and several of them cost more than one)
--
-- A policy's subquery runs under RLS too, so a child table can say "visible
-- when its parent is": `exists (select 1 from parent where parent.id = ...)`
-- inherits every rule of the parent's own policy.

-- Read ----------------------------------------------------------------------

create policy "public read" on public.site_settings
  for select to anon, authenticated using (true);
create policy "public read" on public.menu
  for select to anon, authenticated using (true);
create policy "public read" on public.menu_item
  for select to anon, authenticated using (true);
create policy "public read" on public.product_category
  for select to anon, authenticated using (true);
create policy "public read" on public.blog_category
  for select to anon, authenticated using (true);
create policy "public read" on public.media
  for select to anon, authenticated using (true);

create policy "public read: available, staff all" on public.product
  for select to anon, authenticated
  using (available or (select public.is_staff()));

-- published_at null (a draft) makes the comparison null: hidden.
create policy "public read: published, staff all" on public.page
  for select to anon, authenticated
  using (published_at <= now() or (select public.is_staff()));
create policy "public read: published, staff all" on public.blog_post
  for select to anon, authenticated
  using (published_at <= now() or (select public.is_staff()));

create policy "public read: when the page is visible" on public.page_section
  for select to anon, authenticated
  using (exists (select 1 from public.page as p where p.id = page_id));
create policy "public read: when the product is visible" on public.product_to_category
  for select to anon, authenticated
  using (exists (select 1 from public.product as p where p.id = product_id));
create policy "public read: when the post is visible" on public.blog_post_to_category
  for select to anon, authenticated
  using (exists (select 1 from public.blog_post as p where p.id = blog_post_id));

-- Write: staff only ---------------------------------------------------------
-- The same three policies on every content table. site_settings has no
-- delete grant, so no delete policy.

do $$
declare
  t text;
begin
  foreach t in array array[
    'menu', 'menu_item',
    'product_category', 'product', 'product_to_category',
    'blog_category', 'blog_post', 'blog_post_to_category',
    'page', 'page_section',
    'media',
    'site_settings'
  ] loop
    execute format(
      'create policy "staff insert" on public.%I for insert to authenticated with check ((select public.is_staff()))', t);
    execute format(
      'create policy "staff update" on public.%I for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()))', t);
    if t <> 'site_settings' then
      execute format(
        'create policy "staff delete" on public.%I for delete to authenticated using ((select public.is_staff()))', t);
    end if;
  end loop;
end;
$$;
