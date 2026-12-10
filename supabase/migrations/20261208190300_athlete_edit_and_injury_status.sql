alter table public.registrations
  add column injured boolean not null default false;

create or replace function public.update_athlete_registration(
  p_registration_id uuid,
  p_full_name text,
  p_shirt_number smallint,
  p_position text,
  p_injured boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_team_season_id uuid;
  target_athlete_id uuid;
begin
  select r.team_season_id, r.athlete_id
  into target_team_season_id, target_athlete_id
  from public.registrations r
  where r.id = p_registration_id;

  if target_athlete_id is null or not private.can_access_team_season(target_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;

  if p_full_name is null or pg_catalog.btrim(p_full_name) = '' then
    raise exception 'O nome do atleta é obrigatório.';
  end if;

  update public.athletes
  set full_name = pg_catalog.btrim(p_full_name)
  where id = target_athlete_id;

  update public.registrations
  set shirt_number = p_shirt_number,
      position = nullif(pg_catalog.btrim(p_position), ''),
      injured = coalesce(p_injured, false)
  where id = p_registration_id;
end;
$$;

revoke all on function public.update_athlete_registration(uuid, text, smallint, text, boolean) from public, anon;
grant execute on function public.update_athlete_registration(uuid, text, smallint, text, boolean) to authenticated;
