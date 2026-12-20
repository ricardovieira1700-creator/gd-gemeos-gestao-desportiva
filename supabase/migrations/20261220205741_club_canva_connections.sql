create table public.club_canva_connections (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  refresh_until timestamptz,
  updated_at timestamptz not null default now()
);
create table public.club_canva_oauth_states (
  state text primary key,
  verifier text not null,
  club_id uuid not null references public.clubs(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.club_canva_connections enable row level security;
alter table public.club_canva_oauth_states enable row level security;
revoke all on public.club_canva_connections, public.club_canva_oauth_states from public, anon, authenticated;
grant select, insert, update, delete on public.club_canva_connections, public.club_canva_oauth_states to service_role;
