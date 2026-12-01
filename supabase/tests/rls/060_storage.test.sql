-- Phase 3: the media bucket. Staff upload, replace and delete; everyone else
-- reads only through the public URL (no policy involved). The Storage API
-- runs these same policies on storage.objects; scripts/rls-smoke.mjs checks
-- the real API.
begin;
select plan(12);

create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
end $$;
create function pg_temp.as_user(p_id uuid, p_role text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated', 'user_role', p_role)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.affected(p_sql text) returns integer language plpgsql as $$
declare
  n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function pg_temp.as_anon(), pg_temp.as_user(uuid, text), pg_temp.affected(text)
  to anon, authenticated;

insert into auth.users (id, email) values
  ('66000000-0000-4000-8000-00000000000a', 'rls-storage-a@example.com'),
  ('66000000-0000-4000-8000-0000000000e1', 'rls-storage-editor@example.com');
update public.profiles set role = 'editor' where id = '66000000-0000-4000-8000-0000000000e1';

-- Storage refuses plain DELETEs on its tables unless the Storage API's own
-- setting is on; turn it on to reach the policies.
select set_config('storage.allow_delete_query', 'true', true);

select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media'$$,
  $$values (true, 10485760::bigint, array['image/jpeg', 'image/png', 'image/webp'])$$,
  'the media bucket: public, 10 MB, JPEG/PNG/WebP (no SVG)'
);

select pg_temp.as_user('66000000-0000-4000-8000-0000000000e1', 'editor');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('media', 'rls/editor.webp')$$,
  'editor: uploads to media'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'media' and name like 'rls/%'),
  1,
  'editor: lists media objects'
);
select is(
  pg_temp.affected($$update storage.objects set name = 'rls/renamed.webp' where name = 'rls/editor.webp'$$),
  1,
  'editor: renames (moves) an object'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('other-bucket', 'rls/x.webp')$$,
  '42501', 'new row violates row-level security policy for table "objects"',
  'editor: the policies cover the media bucket only'
);

select pg_temp.as_user('66000000-0000-4000-8000-00000000000a', 'customer');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('media', 'rls/customer.webp')$$,
  '42501', 'new row violates row-level security policy for table "objects"',
  'customer: can''t upload'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'media'),
  0,
  'customer: can''t list the bucket'
);
select is(
  pg_temp.affected($$update storage.objects set name = 'rls/hacked.webp' where bucket_id = 'media'$$),
  0,
  'customer: can''t replace or move objects'
);
select is(
  pg_temp.affected($$delete from storage.objects where bucket_id = 'media'$$),
  0,
  'customer: can''t delete objects'
);

select pg_temp.as_anon();
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('media', 'rls/anon.webp')$$,
  '42501', 'new row violates row-level security policy for table "objects"',
  'anon: can''t upload'
);

select pg_temp.as_user('66000000-0000-4000-8000-0000000000e1', 'editor');
select is(
  pg_temp.affected($$delete from storage.objects where bucket_id = 'media' and name = 'rls/renamed.webp'$$),
  1,
  'editor: deletes an object'
);

reset role;
select is(
  (select count(*)::int from storage.objects where name like 'rls/%'),
  0,
  'nothing left behind'
);

select * from finish();
rollback;
