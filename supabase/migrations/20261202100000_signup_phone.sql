-- Phase 7: the sign-up form asks for a phone, but nobody can update their
-- profile before confirming the email (no session until then), so
-- handle_new_user also takes the phone from the sign-up metadata
-- (supabase.auth.signUp({ options: { data: { name, phone } } })).
--
-- Only a phone that passes CHK_profiles_phone is stored; anything else is
-- null, so a bad value never makes a sign-up fail. Users can edit their
-- metadata later (updateUser({ data })), but this trigger runs on insert
-- only: the profile's phone is changed through the profile, as before.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(btrim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''), '[[:cntrl:]]', '', 'g')), 100);
  v_phone text := btrim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
begin
  if char_length(v_name) < 2 then
    v_name := left(regexp_replace(split_part(coalesce(new.email, ''), '@', 1), '[[:cntrl:]]', '', 'g'), 100);
  end if;
  if char_length(v_name) < 2 then
    v_name := 'Користувач';
  end if;
  -- The same pattern as CHK_profiles_phone.
  if v_phone !~ '^\+?[0-9[:space:]()-]{7,20}$' then
    v_phone := null;
  end if;

  insert into public.profiles (id, name, phone, email, email_confirmed_at, banned_until)
  values (new.id, v_name, v_phone, new.email, new.email_confirmed_at, new.banned_until);
  return new;
end;
$$;
