-- Keep admin mutation policies off SELECT so policy subqueries cannot recurse
-- through the read policies on teams and team_seasons.

drop policy profiles_admin_manage on public.profiles;
create policy profiles_admin_insert on public.profiles
for insert with check (private.is_club_admin(club_id));
create policy profiles_admin_update on public.profiles
for update using (private.is_club_admin(club_id))
with check (private.is_club_admin(club_id));
create policy profiles_admin_delete on public.profiles
for delete using (private.is_club_admin(club_id));

drop policy seasons_admin_manage on public.seasons;
create policy seasons_admin_insert on public.seasons
for insert with check (private.is_club_admin(club_id));
create policy seasons_admin_update on public.seasons
for update using (private.is_club_admin(club_id))
with check (private.is_club_admin(club_id));
create policy seasons_admin_delete on public.seasons
for delete using (private.is_club_admin(club_id));

drop policy teams_admin_manage on public.teams;
create policy teams_admin_insert on public.teams
for insert with check (private.is_club_admin(club_id));
create policy teams_admin_update on public.teams
for update using (private.is_club_admin(club_id))
with check (private.is_club_admin(club_id));
create policy teams_admin_delete on public.teams
for delete using (private.is_club_admin(club_id));

drop policy team_seasons_admin_manage on public.team_seasons;
create policy team_seasons_admin_insert on public.team_seasons
for insert with check (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id
      and private.is_club_admin(t.club_id)
  )
);
create policy team_seasons_admin_update on public.team_seasons
for update using (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id
      and private.is_club_admin(t.club_id)
  )
)
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id
      and private.is_club_admin(t.club_id)
  )
);
create policy team_seasons_admin_delete on public.team_seasons
for delete using (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id
      and private.is_club_admin(t.club_id)
  )
);

drop policy team_assignments_admin_manage on public.team_assignments;
create policy team_assignments_admin_insert on public.team_assignments
for insert with check (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and private.is_club_admin(t.club_id)
  )
);
create policy team_assignments_admin_update on public.team_assignments
for update using (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and private.is_club_admin(t.club_id)
  )
)
with check (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and private.is_club_admin(t.club_id)
  )
);
create policy team_assignments_admin_delete on public.team_assignments
for delete using (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and private.is_club_admin(t.club_id)
  )
);
