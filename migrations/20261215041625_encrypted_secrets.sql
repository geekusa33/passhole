-- Only the server-side connector (table owner) may access ciphertext.
create table public.secrets (
  token text primary key check (token ~ '^[0-9a-f]{64}$'),
  payload text not null check (length(payload) between 40 and 11000),
  expires timestamptz not null,
  remaining smallint not null check (remaining between 1 and 5)
);
create index secrets_expiry on public.secrets (expires);
alter table public.secrets enable row level security;
revoke all on public.secrets from public, anon, authenticated;
create policy deny_client_access on public.secrets as restrictive
  for all to anon, authenticated using (false) with check (false);
