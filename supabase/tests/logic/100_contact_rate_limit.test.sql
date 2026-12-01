-- Phase 4: submit_contact and hit_rate_limit, as service_role (the site's
-- route handlers). now() is fixed within this transaction, so a new window
-- is simulated by moving window_start back.
begin;
select plan(15);

create function pg_temp.error_of(p_sql text) returns jsonb language plpgsql as $$
declare
  v_code text;
  v_message text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_message = message_text;
  return jsonb_build_object('code', v_code, 'message', v_message);
end $$;
grant execute on function pg_temp.error_of(text) to anon, authenticated, service_role;

-- submit_contact ---------------------------------------------------------------------

set local role anon;
select throws_ok(
  $$select public.submit_contact('Іван', 'ivan@example.com', 'Привіт')$$,
  '42501', 'permission denied for function submit_contact',
  'anon can''t submit directly (only the route handler)'
);
reset role;

set local role service_role;
select set_config('test.contact', public.submit_contact('  Іван  ', ' ivan@example.com ', '  Чи можна на суботу?  ')::text, true);
select ok(
  current_setting('test.contact')::jsonb ? 'id' and current_setting('test.contact')::jsonb ? 'createdAt',
  'returns the id and creation time'
);
select results_eq(
  format($$select name, email, message, handled_at from public.contact_submission where id = %L$$,
    current_setting('test.contact')::jsonb ->> 'id'),
  $$values ('Іван'::varchar, 'ivan@example.com'::varchar, 'Чи можна на суботу?'::text, null::timestamptz)$$,
  'stored trimmed and unhandled'
);
select is(
  pg_temp.error_of($$select public.submit_contact('Іван', 'no-at-sign', 'Привіт')$$) ->> 'code',
  '23514',
  'an invalid email: the table check refuses it'
);
select is(
  pg_temp.error_of($$select public.submit_contact('   ', 'ivan@example.com', 'Привіт')$$) ->> 'code',
  '23514',
  'a blank name: refused'
);
select is(
  pg_temp.error_of(format($$select public.submit_contact('Іван', 'ivan@example.com', %L)$$, repeat('a', 5001))) ->> 'code',
  '23514',
  'a message over 5000 characters: refused'
);

-- hit_rate_limit ------------------------------------------------------------------------

select is(
  array[
    public.hit_rate_limit('test:contact:1.2.3.4', 2, '1 hour'),
    public.hit_rate_limit('test:contact:1.2.3.4', 2, '1 hour'),
    public.hit_rate_limit('test:contact:1.2.3.4', 2, '1 hour')
  ],
  array[true, true, false],
  'max 2: two hits allowed, the third refused'
);
select is(
  public.hit_rate_limit('test:contact:5.6.7.8', 2, '1 hour'),
  true,
  'another key has its own counter'
);
select is(
  public.hit_rate_limit('test:contact:1.2.3.4', 2, '1 hour'),
  false,
  'still refused within the window'
);

reset role;
select ok(
  exists (select 1 from private.rate_limit where key = encode(extensions.digest('test:contact:1.2.3.4', 'sha256'), 'hex'))
  and not exists (select 1 from private.rate_limit where key like '%1.2.3.4%'),
  'the key is stored as a SHA-256 hash, never as given'
);
select is(
  (select hits from private.rate_limit where key = encode(extensions.digest('test:contact:1.2.3.4', 'sha256'), 'hex')),
  4,
  'refused hits count too (as Nest''s throttler)'
);

-- The window ends.
update private.rate_limit
set window_start = now() - interval '61 minutes'
where key = encode(extensions.digest('test:contact:1.2.3.4', 'sha256'), 'hex');
set local role service_role;
select is(public.hit_rate_limit('test:contact:1.2.3.4', 2, '1 hour'), true, 'a new window: allowed again');
reset role;
select is(
  (select hits from private.rate_limit where key = encode(extensions.digest('test:contact:1.2.3.4', 'sha256'), 'hex')),
  1,
  'the new window starts counting from 1'
);

-- Old counters are cleaned up by later calls.
insert into private.rate_limit (key, window_start, hits) values ('stale', now() - interval '3 days', 5);
set local role service_role;
select public.hit_rate_limit('test:other', 10, '1 hour');
reset role;
select ok(not exists (select 1 from private.rate_limit where key = 'stale'), 'counters older than 2 days are deleted');

set local role authenticated;
select throws_ok(
  $$select public.hit_rate_limit('x', 1, '1 hour')$$,
  '42501', 'permission denied for function hit_rate_limit',
  'authenticated can''t touch the counters'
);
reset role;

select * from finish();
rollback;
