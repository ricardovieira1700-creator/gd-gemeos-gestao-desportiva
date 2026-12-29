-- Confirmed federation identities. Never infer identity from a shirt number.
create table private.fpf_player_identity_links (
  source text not null check (source = 'fpf'),
  external_player_id text not null check (external_player_id ~ '^[0-9]+$'),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  source_name text not null,
  confirmed_at timestamptz not null default now(),
  primary key (source, external_player_id, registration_id)
);
alter table private.fpf_player_identity_links enable row level security;
revoke all on private.fpf_player_identity_links from public, anon, authenticated;

-- The club confirmed that the FPF goalkeeper is registered as Micoli.
insert into private.fpf_player_identity_links(source,external_player_id,registration_id,source_name)
select 'fpf','4683336',r.id,'Rodrigo Gonçalves'
from public.registrations r
join public.athletes a on a.id=r.athlete_id
where r.team_season_id='9db68a7e-ce7f-4edf-a61b-1b3093992a78'
  and a.full_name='Micoli';
