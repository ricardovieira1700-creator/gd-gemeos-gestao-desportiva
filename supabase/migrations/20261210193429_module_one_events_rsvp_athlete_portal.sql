alter type public.app_role add value if not exists 'athlete';

alter table public.profiles
  add column athlete_id uuid references public.athletes(id) on delete set null;

create unique index profiles_athlete_link_unique
  on public.profiles(athlete_id) where athlete_id is not null;

create or replace function private.ensure_profile_athlete_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare athlete_club_id uuid;
begin
  if new.role::text = 'athlete' then
    if new.athlete_id is null then
      raise exception 'Um perfil de atleta tem de estar associado a um atleta.';
    end if;
    select a.club_id into athlete_club_id
    from public.athletes a where a.id = new.athlete_id;
    if athlete_club_id is null or athlete_club_id <> new.club_id then
      raise exception 'O perfil e o atleta têm de pertencer ao mesmo clube.';
    end if;
  elsif new.athlete_id is not null then
    raise exception 'Só um perfil de atleta pode estar ligado a um atleta.';
  end if;
  return new;
end;
$$;

revoke all on function private.ensure_profile_athlete_scope() from public, anon, authenticated, service_role;
create trigger profile_athlete_scope
before insert or update of role, club_id, athlete_id on public.profiles
for each row execute function private.ensure_profile_athlete_scope();

alter table public.matches add column equipment_note text;

alter table public.event_availability
  add column response_note text check (response_note is null or pg_catalog.length(response_note) <= 500),
  add column response_source text not null default 'staff' check (response_source in ('staff', 'athlete'));

create or replace function private.athlete_owns_registration(target_registration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.registrations r
    join public.profiles p on p.athlete_id = r.athlete_id
    where r.id = target_registration_id
      and r.active
      and p.id = (select auth.uid())
      and p.role::text = 'athlete'
  );
$$;

revoke all on function private.athlete_owns_registration(uuid) from public, anon;
grant execute on function private.athlete_owns_registration(uuid) to authenticated, service_role;

create policy event_availability_athlete_read on public.event_availability
for select to authenticated
using (private.athlete_owns_registration(registration_id));

create policy event_availability_athlete_insert on public.event_availability
for insert to authenticated
with check (
  private.athlete_owns_registration(registration_id)
  and recorded_by = (select auth.uid())
  and response_source = 'athlete'
);

create policy event_availability_athlete_update on public.event_availability
for update to authenticated
using (private.athlete_owns_registration(registration_id))
with check (
  private.athlete_owns_registration(registration_id)
  and recorded_by = (select auth.uid())
  and response_source = 'athlete'
);

create view public.athlete_schedule
with (security_barrier = true)
as
  select
    r.id as registration_id,
    ts.id as team_season_id,
    'training'::text as event_kind,
    s.id as event_id,
    s.title,
    null::text as opponent,
    null::boolean as is_home,
    s.starts_at,
    s.ends_at,
    s.venue,
    null::text as meeting_point,
    null::timestamptz as arrival_at,
    array_to_string(s.materials, ', ') as equipment,
    'scheduled'::text as event_status,
    t.name as team_name,
    se.name as season_name
  from public.profiles p
  join public.registrations r on r.athlete_id = p.athlete_id and r.active
  join public.team_seasons ts on ts.id = r.team_season_id
  join public.teams t on t.id = ts.team_id
  join public.seasons se on se.id = ts.season_id
  join public.training_sessions s on s.team_season_id = ts.id
  where p.id = (select auth.uid()) and p.role::text = 'athlete'

  union all

  select
    r.id as registration_id,
    ts.id as team_season_id,
    'match'::text as event_kind,
    m.id as event_id,
    m.opponent as title,
    m.opponent,
    m.is_home,
    m.kickoff_at as starts_at,
    null::timestamptz as ends_at,
    m.venue,
    m.meeting_point,
    m.arrival_at,
    m.equipment_note as equipment,
    m.status::text as event_status,
    t.name as team_name,
    se.name as season_name
  from public.profiles p
  join public.registrations r on r.athlete_id = p.athlete_id and r.active
  join public.team_seasons ts on ts.id = r.team_season_id
  join public.teams t on t.id = ts.team_id
  join public.seasons se on se.id = ts.season_id
  join public.matches m on m.team_season_id = ts.id
  where p.id = (select auth.uid()) and p.role::text = 'athlete';

revoke all on public.athlete_schedule from anon, authenticated;
grant select on public.athlete_schedule to authenticated;
