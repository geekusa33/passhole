-- No browser role can access rate counters, salts or branch identity.
create table public.passhole_state (
  singleton boolean primary key default true check (singleton),
  branch_hash text not null,
  cleaned_at timestamptz
);
create table public.passhole_limits (
  minute bigint not null,
  scope text not null,
  hits integer not null default 1,
  salt uuid default gen_random_uuid(),
  primary key (minute,scope)
);
alter table public.passhole_state enable row level security;
alter table public.passhole_limits enable row level security;
revoke all on public.passhole_state, public.passhole_limits from public, anon, authenticated;
create policy server_state on public.passhole_state as restrictive
  for all to anon, authenticated using (false) with check (false);
create policy server_limits on public.passhole_limits as restrictive
  for all to anon, authenticated using (false) with check (false);
