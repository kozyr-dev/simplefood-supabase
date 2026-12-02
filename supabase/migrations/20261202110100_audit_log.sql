-- Phase 8, step 8: who changed what in the admin, and when (Nest's D11 log
-- lines). Column NAMES only, never values: no emails, phones or messages end
-- up here.
--
-- In public with RLS (admins read; nobody writes but the trigger, which runs
-- as its owner), so no grant on private is needed for reading.

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- auth.uid(): null for service_role (orders, contact messages, the import)
  -- and for Auth's own updates (bans reach profiles through its sync trigger).
  -- No foreign key: an entry outlives its actor's account.
  actor uuid,
  table_name text not null,
  -- The row's id; for link tables, their two ids joined with "/".
  record_id text not null,
  operation text not null,
  -- Updates only: the columns whose values changed (updated_at left out).
  changed_columns text[],
  constraint "CHK_audit_log_operation" check (operation in ('insert', 'update', 'delete'))
);

comment on table public.audit_log is 'Admin changes: actor, table, record, operation, changed column names. Never values.';

create index "IDX_audit_log_at" on public.audit_log (at desc, id desc);
create index "IDX_audit_log_table" on public.audit_log (table_name, at desc);
create index "IDX_audit_log_actor" on public.audit_log (actor, at desc);

alter table public.audit_log enable row level security;

grant select on public.audit_log to authenticated;
create policy "admin read" on public.audit_log
  for select to authenticated
  using ((select public.has_role('admin')));

-- ---------------------------------------------------------------------------
-- The trigger
-- ---------------------------------------------------------------------------
create function private.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_changed text[];
  v_id text;
begin
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_changed
    from jsonb_object_keys(to_jsonb(new)) as k
    where k <> 'updated_at'
      and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k;
    -- Nothing really changed (e.g. a save without edits): no entry.
    if v_changed is null then
      return null;
    end if;
  end if;

  v_id := coalesce(
    v_row ->> 'id',
    (select string_agg(e.value, '/' order by e.key)
     from jsonb_each_text(v_row) as e
     where e.key like '%\_id')
  );

  insert into public.audit_log (actor, table_name, record_id, operation, changed_columns)
  values (auth.uid(), tg_table_name, v_id, lower(tg_op), v_changed);
  return null;
end;
$$;

comment on function private.write_audit_log() is
  'AFTER row trigger: one audit_log entry per insert, real update or delete; column names only.';

-- Content, menus, settings and media: everything the admin edits.
do $$
declare
  t text;
begin
  foreach t in array array[
    'product', 'product_category', 'product_to_category',
    'blog_post', 'blog_category', 'blog_post_to_category',
    'page', 'page_section', 'menu', 'menu_item', 'site_settings', 'media'
  ] loop
    execute format(
      'create trigger audit after insert or update or delete on public.%I
         for each row execute function private.write_audit_log()', t);
  end loop;
end;
$$;

-- Accounts: role changes and edits (sign-ups are inserts by Auth: not logged).
create trigger audit after update or delete on public.profiles
  for each row execute function private.write_audit_log();
-- Orders: status changes (new orders come from the site, not the admin).
create trigger audit after update on public.customer_order
  for each row execute function private.write_audit_log();
-- Messages: handled and deleted (new ones come from the site).
create trigger audit after update or delete on public.contact_submission
  for each row execute function private.write_audit_log();

-- ---------------------------------------------------------------------------
-- Reading: with the actor's name (admins only, as the table)
-- ---------------------------------------------------------------------------
create view public.admin_audit_log
with (security_invoker = on)
as
select a.*, p.name as actor_name
from public.audit_log as a
left join public.profiles as p on p.id = a.actor
where (select public.has_role('admin'));

comment on view public.admin_audit_log is 'Admin: the audit log with the actor''s name (admins only).';
grant select on public.admin_audit_log to authenticated;

-- ---------------------------------------------------------------------------
-- Retention: 90 days, pruned from the site's daily keep-alive (service_role)
-- ---------------------------------------------------------------------------
create function public.prune_audit_log()
returns integer
language sql
set search_path = ''
as $$
  with gone as (
    delete from public.audit_log where at < now() - interval '90 days' returning 1
  )
  select count(*)::int from gone;
$$;

comment on function public.prune_audit_log() is 'Deletes audit entries older than 90 days; service_role only.';
revoke execute on function public.prune_audit_log() from public, anon, authenticated;
grant execute on function public.prune_audit_log() to service_role;
grant delete on public.audit_log to service_role;
