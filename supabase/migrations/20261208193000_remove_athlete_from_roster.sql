create or replace function public.remove_athlete_registration(
  p_registration_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_team_season_id uuid;
begin
  select r.team_season_id
  into target_team_season_id
  from public.registrations r
  where r.id = p_registration_id
  for update;

  if target_team_season_id is null or not private.can_access_team_season(target_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;

  update public.registrations
  set active = false
  where id = p_registration_id;
end;
$$;

revoke all on function public.remove_athlete_registration(uuid) from public, anon;
grant execute on function public.remove_athlete_registration(uuid) to authenticated;
