-- Extensions and the `private` schema used by every later migration.
--
-- Extensions go into `extensions` (Supabase's convention), so their
-- functions never show up in the API.
--   moddatetime   - keeps updated_at current (the TypeORM entities did it before)
--   pg_jsonschema - validates page_section.data per section type (S12)
create extension if not exists moddatetime with schema extensions;
create extension if not exists pg_jsonschema with schema extensions;

-- `private` holds internal functions (triggers, validation helpers) and,
-- later, internal tables (rate limits). PostgREST exposes only `public`
-- (and `graphql_public`), and anon/authenticated get no USAGE here, so
-- nothing in this schema is reachable through the API.
create schema if not exists private;
revoke all on schema private from public;

comment on schema private is
  'Internal functions and tables. Not exposed through the API (PostgREST serves only public).';
