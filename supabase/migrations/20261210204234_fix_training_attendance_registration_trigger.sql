create or replace function private.ensure_event_registration_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_team_season uuid;
begin
  if tg_table_name = 'attendance' then
    select team_season_id into expected_team_season
    from public.training_sessions
    where id = new.training_session_id;
  elsif tg_table_name = 'match_squad'
     or tg_table_name = 'match_events'
     or tg_table_name = 'athlete_match_reviews' then
    select team_season_id into expected_team_season
    from public.matches
    where id = new.match_id;
  end if;

  if tg_table_name = 'attendance'
     or tg_table_name = 'match_squad'
     or tg_table_name = 'athlete_match_reviews' then
    if new.registration_id is not null and not exists (
      select 1
      from public.registrations r
      where r.id = new.registration_id
        and r.team_season_id = expected_team_season
    ) then
      raise exception 'O atleta não pertence à equipa desta atividade.';
    end if;
  elsif tg_table_name = 'match_events' then
    if new.athlete_registration_id is not null and not exists (
      select 1
      from public.registrations r
      where r.id = new.athlete_registration_id
        and r.team_season_id = expected_team_season
    ) then
      raise exception 'O atleta não pertence à equipa deste jogo.';
    end if;

    if new.related_registration_id is not null and not exists (
      select 1
      from public.registrations r
      where r.id = new.related_registration_id
        and r.team_season_id = expected_team_season
    ) then
      raise exception 'O atleta relacionado não pertence à equipa deste jogo.';
    end if;
  end if;

  return new;
end;
$$;
