-- Phase 3: the `media` Storage bucket (S10) and who may write to it.
--
-- Created here, not in config.toml's [storage.buckets] (local only), so
-- `supabase db push` creates it on the remote project too.
--   - public: files are served at /storage/v1/object/public/media/<path>,
--     with no policy check (anyone can read; nobody can list through the API)
--   - 10 MB, JPEG, PNG and WebP only (no SVG: it can carry scripts). The
--     admin resizes and re-encodes before upload (phase 8).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Policies on storage.objects cover every bucket, so each one names its
-- bucket. Staff do everything: upload needs insert; upsert (overwrite) also
-- select and update; remove needs delete (and select to find the object).
create policy "media: staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (select public.is_staff()));

create policy "media: staff upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (select public.is_staff()));

create policy "media: staff update" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and (select public.is_staff()))
  with check (bucket_id = 'media' and (select public.is_staff()));

create policy "media: staff delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (select public.is_staff()));
