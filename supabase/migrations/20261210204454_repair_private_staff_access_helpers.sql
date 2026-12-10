create or replace function private.can_access_registration(target_registration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.registrations r
    where r.id = target_registration_id
      and private.can_access_team_season(r.team_season_id)
  );
$$;

create or replace function private.can_access_training_session(target_training_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.training_sessions ts
    where ts.id = target_training_id
      and private.can_access_team_season(ts.team_season_id)
  );
$$;

create or replace function private.can_access_match(target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    where m.id = target_match_id
      and private.can_access_team_season(m.team_season_id)
  );
$$;
