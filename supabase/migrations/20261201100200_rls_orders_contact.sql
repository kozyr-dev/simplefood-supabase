-- Phase 3: RLS for orders and contact messages.
-- Nobody inserts or deletes orders through the API: place_order (phase 4)
-- runs as service_role, which bypasses RLS. Same for submit_contact.

-- Orders ---------------------------------------------------------------------

create policy "own or staff read" on public.customer_order
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

-- The column grant limits this to `status`; the transition rules are a
-- trigger (phase 4).
create policy "staff update" on public.customer_order
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

create policy "read when the order is visible" on public.order_item
  for select to authenticated
  using (exists (select 1 from public.customer_order as o where o.id = order_id));

-- Contact messages -------------------------------------------------------------

create policy "staff read" on public.contact_submission
  for select to authenticated
  using ((select public.is_staff()));

-- The column grant limits this to `handled_at`.
create policy "staff update" on public.contact_submission
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

create policy "admin delete" on public.contact_submission
  for delete to authenticated
  using ((select public.has_role('admin')));
