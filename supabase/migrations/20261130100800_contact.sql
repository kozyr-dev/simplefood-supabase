-- Messages from the contact form. Ported from
-- api/src/database/migrations/1793981468623-AddContactSubmissions.ts.
create table public.contact_submission (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name varchar(100) not null,
  email varchar(254) not null,
  message text not null,
  handled_at timestamptz,
  constraint "CHK_contact_submission_email" check (position('@' in email) > 1),
  constraint "CHK_contact_submission_message_length" check (char_length(message) between 1 and 5000),
  constraint "CHK_contact_submission_name_not_empty" check (name <> '')
);

comment on column public.contact_submission.handled_at is 'Set by staff when answered; null = unhandled (the dashboard counts these).';

create trigger set_updated_at
  before update on public.contact_submission
  for each row execute function extensions.moddatetime(updated_at);

alter table public.contact_submission enable row level security;
