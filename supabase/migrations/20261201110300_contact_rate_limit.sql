-- Phase 4: contact messages and rate limits (S16). Both are called only by
-- the site's route handlers, with the secret key (service_role).

-- ---------------------------------------------------------------------------
-- submit_contact
-- ---------------------------------------------------------------------------
-- The site's POST /api/contact (S6): Turnstile and the rate limit first,
-- then this. The table's checks refuse bad input (23514): an empty name,
-- an email without "@", a message outside 1-5000 characters.
create function public.submit_contact(p_name text, p_email text, p_message text)
returns jsonb
language sql
set search_path = ''
as $$
  insert into public.contact_submission (name, email, message)
  values (btrim(p_name), btrim(p_email), btrim(p_message))
  returning jsonb_build_object('id', id, 'createdAt', created_at);
$$;

comment on function public.submit_contact(text, text, text) is
  'service_role only (the site''s POST /api/contact): stores a contact message.';

grant execute on function public.submit_contact(text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Rate limits
-- ---------------------------------------------------------------------------
-- A fixed window per key. The key is stored as a SHA-256 hash: the route
-- handlers build keys from IPs and emails, which don't belong in the
-- database.
create table private.rate_limit (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

comment on table private.rate_limit is
  'Rate-limit counters (S16), written by public.hit_rate_limit(). key = sha256 hex of the caller''s key.';

-- RLS is on like everywhere; service_role bypasses it, and nobody else has
-- grants or usage on `private` for tables.
alter table private.rate_limit enable row level security;

grant usage on schema private to service_role;
grant select, insert, update, delete on private.rate_limit to service_role;

-- Counts one hit for p_key and says whether it's allowed: true while the
-- window has at most p_max hits. p_window: at most a day. A new window starts when the old one has
-- ended. A request counts even if it then fails, as in Nest's throttler.
-- The handlers' keys (phase 7):
--   order:user:<id> or order:ip:<ip>   10 per hour
--   contact:<ip>:<lowercased email>     5 per hour
create function public.hit_rate_limit(p_key text, p_max integer, p_window interval)
returns boolean
language sql
set search_path = ''
as $$
  -- Housekeeping: counters older than 2 days (windows are at most a day;
  -- the site uses 1 hour). Never this key's row: one statement mustn't both
  -- delete and update the same row.
  with cleanup as (
    delete from private.rate_limit
    where window_start < now() - interval '2 days'
      and key <> encode(extensions.digest(p_key, 'sha256'), 'hex')
  )
  insert into private.rate_limit as r (key, window_start, hits)
  values (encode(extensions.digest(p_key, 'sha256'), 'hex'), now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start + p_window <= now() then 1 else r.hits + 1 end,
        window_start = case when r.window_start + p_window <= now() then now() else r.window_start end
  returning hits <= p_max;
$$;

comment on function public.hit_rate_limit(text, integer, interval) is
  'service_role only: counts a hit for the key; true while the current window has at most p_max hits.';

grant execute on function public.hit_rate_limit(text, integer, interval) to service_role;
