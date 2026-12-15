-- Existing clients know their lookup token. New protected links supply a
-- separate status ID so checking availability needs no passphrase.
alter table public.secrets add column status_id text
  check (status_id ~ '^[0-9a-f]{64}$');
update public.secrets set status_id = encode(sha256(convert_to(token,'UTF8')),'hex');
create index secrets_status on public.secrets (status_id);
