create or replace function private.ensure_club_expense_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.team_season_id is not null and not exists (
    select 1 from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = new.team_season_id and t.club_id = new.club_id
  ) then
    raise exception 'A equipa da despesa tem de pertencer ao clube.';
  end if;
  return new;
end;
$$;
revoke all on function private.ensure_club_expense_scope() from public, anon, authenticated, service_role;
create trigger club_expenses_team_scope
before insert or update on public.club_expenses
for each row execute function private.ensure_club_expense_scope();
