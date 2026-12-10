-- Keep SECURITY DEFINER helpers outside the PostgREST exposed schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

alter function public.ensure_team_season_club() set schema private;
alter function public.ensure_registration_club() set schema private;
alter function public.ensure_assignment_club() set schema private;
alter function public.ensure_match_competition_scope() set schema private;
alter function public.ensure_event_registration_scope() set schema private;
alter function public.recalculate_match_score(uuid) set schema private;
alter function public.match_event_score_trigger() set schema private;
alter function public.is_club_admin(uuid) set schema private;
alter function public.can_access_team_season(uuid) set schema private;
alter function public.can_access_training_session(uuid) set schema private;
alter function public.can_access_match(uuid) set schema private;
alter function public.can_access_registration(uuid) set schema private;

-- Empty search paths prevent SECURITY DEFINER functions from resolving attacker-created objects.
alter function private.ensure_team_season_club() set search_path = '';
alter function private.ensure_registration_club() set search_path = '';
alter function private.ensure_assignment_club() set search_path = '';
alter function private.ensure_match_competition_scope() set search_path = '';
alter function private.ensure_event_registration_scope() set search_path = '';
alter function private.recalculate_match_score(uuid) set search_path = '';
alter function private.match_event_score_trigger() set search_path = '';
alter function private.is_club_admin(uuid) set search_path = '';
alter function private.can_access_team_season(uuid) set search_path = '';
alter function private.can_access_training_session(uuid) set search_path = '';
alter function private.can_access_match(uuid) set search_path = '';
alter function private.can_access_registration(uuid) set search_path = '';

-- RLS and the two public, SECURITY INVOKER RPCs still need these permission helpers.
revoke all on function private.is_club_admin(uuid) from public, anon;
revoke all on function private.can_access_team_season(uuid) from public, anon;
revoke all on function private.can_access_training_session(uuid) from public, anon;
revoke all on function private.can_access_match(uuid) from public, anon;
revoke all on function private.can_access_registration(uuid) from public, anon;
grant execute on function private.is_club_admin(uuid) to authenticated, service_role;
grant execute on function private.can_access_team_season(uuid) to authenticated, service_role;
grant execute on function private.can_access_training_session(uuid) to authenticated, service_role;
grant execute on function private.can_access_match(uuid) to authenticated, service_role;
grant execute on function private.can_access_registration(uuid) to authenticated, service_role;

-- Trigger functions are callable only by their already-installed table triggers.
revoke all on function private.ensure_team_season_club() from public, anon, authenticated, service_role;
revoke all on function private.ensure_registration_club() from public, anon, authenticated, service_role;
revoke all on function private.ensure_assignment_club() from public, anon, authenticated, service_role;
revoke all on function private.ensure_match_competition_scope() from public, anon, authenticated, service_role;
revoke all on function private.ensure_event_registration_scope() from public, anon, authenticated, service_role;
revoke all on function private.match_event_score_trigger() from public, anon, authenticated, service_role;
revoke all on function private.recalculate_match_score(uuid) from public, anon, authenticated, service_role;

-- Update public RPC implementations to call their moved private helpers.
create or replace function public.create_athlete_registration(
  p_team_season_id uuid,
  p_full_name text,
  p_shirt_number smallint default null,
  p_position text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_club_id uuid;
  new_athlete_id uuid;
  new_registration_id uuid;
begin
  select t.club_id into target_club_id
  from public.team_seasons ts
  join public.teams t on t.id = ts.team_id
  where ts.id = p_team_season_id;

  if target_club_id is null or not private.can_access_team_season(p_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;

  insert into public.athletes (club_id, full_name)
  values (target_club_id, trim(p_full_name))
  returning id into new_athlete_id;

  insert into public.registrations (athlete_id, team_season_id, shirt_number, position)
  values (new_athlete_id, p_team_season_id, p_shirt_number, nullif(trim(p_position), ''))
  returning id into new_registration_id;

  return new_registration_id;
end;
$$;

alter function public.create_athlete_registration(uuid, text, smallint, text) set search_path = '';

create or replace function public.set_match_captain(
  target_match_id uuid,
  target_registration_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.can_access_match(target_match_id) then
    raise exception 'Sem permissão para gerir este jogo.';
  end if;

  update public.match_squad
  set is_captain = false
  where match_id = target_match_id;

  update public.match_squad
  set is_captain = true
  where match_id = target_match_id
    and registration_id = target_registration_id;

  if not found then
    raise exception 'O capitão tem de pertencer à convocatória.';
  end if;
end;
$$;

alter function public.set_match_captain(uuid, uuid) set search_path = '';

-- Cache auth.uid() once per statement in these read policies.
alter policy clubs_read_member on public.clubs using (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.club_id = clubs.id
  )
);

alter policy profiles_read_self_or_admin on public.profiles using (
  id = (select auth.uid()) or private.is_club_admin(club_id)
);

alter policy team_assignments_read_scope on public.team_assignments using (
  profile_id = (select auth.uid())
  or private.can_access_team_season(team_season_id)
);
