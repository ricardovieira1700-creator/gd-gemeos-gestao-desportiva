-- Public competition results are available to staff assigned to the team.
create policy competition_sources_dashboard_read on public.club_competition_sources
for select to authenticated using (private.can_access_team_season(team_season_id));
create policy competition_standings_dashboard_read on public.club_competition_standings
for select to authenticated using (exists (
  select 1 from public.club_competition_sources s
  where s.id=source_id and private.can_access_team_season(s.team_season_id)
));
