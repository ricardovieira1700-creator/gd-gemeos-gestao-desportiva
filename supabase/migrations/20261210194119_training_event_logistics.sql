alter table public.training_sessions
  add column meeting_point text,
  add column arrival_at timestamptz,
  add column equipment_note text;

create or replace view public.athlete_schedule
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
    s.meeting_point,
    s.arrival_at,
    nullif(pg_catalog.concat_ws(', ', nullif(pg_catalog.btrim(s.equipment_note), ''), nullif(pg_catalog.array_to_string(s.materials, ', '), '')), '') as equipment,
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
