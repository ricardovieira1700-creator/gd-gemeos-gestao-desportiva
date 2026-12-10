create or replace function private.can_create_team_season(target_team_id uuid, target_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teams t
    join public.seasons s on s.id = target_season_id
    join public.profiles p on p.id = (select auth.uid())
    where t.id = target_team_id
      and t.club_id = s.club_id
      and p.club_id = t.club_id
      and p.role = 'admin'
  );
$$;

revoke all on function private.can_create_team_season(uuid, uuid) from public, anon;
grant execute on function private.can_create_team_season(uuid, uuid) to authenticated, service_role;

drop policy if exists team_seasons_admin_insert on public.team_seasons;
create policy team_seasons_admin_insert on public.team_seasons
for insert to authenticated
with check (private.can_create_team_season(team_id, season_id));
