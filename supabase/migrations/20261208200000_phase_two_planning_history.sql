create table public.season_objectives (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  title text not null,
  category text not null default 'coletivo',
  description text,
  target text,
  due_date date,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'achieved')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0)
);

create table public.planning_cycles (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  parent_cycle_id uuid references public.planning_cycles(id) on delete cascade,
  cycle_type text not null check (cycle_type in ('mesocycle', 'microcycle')),
  title text not null,
  starts_on date not null,
  ends_on date not null,
  focus text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  check ((cycle_type = 'mesocycle' and parent_cycle_id is null) or (cycle_type = 'microcycle' and parent_cycle_id is not null))
);

create table public.game_models (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null unique references public.team_seasons(id) on delete cascade,
  formation text,
  build_up text,
  attack text,
  defense text,
  transitions text,
  set_pieces text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index season_objectives_team_due_idx on public.season_objectives(team_season_id, due_date);
create index planning_cycles_team_dates_idx on public.planning_cycles(team_season_id, starts_on, ends_on);

create or replace function private.ensure_planning_cycle_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent_team_season_id uuid;
  parent_type text;
  parent_start date;
  parent_end date;
begin
  if new.parent_cycle_id is null then
    return new;
  end if;

  select c.team_season_id, c.cycle_type, c.starts_on, c.ends_on
  into parent_team_season_id, parent_type, parent_start, parent_end
  from public.planning_cycles c
  where c.id = new.parent_cycle_id;

  if parent_team_season_id is null
     or parent_team_season_id <> new.team_season_id
     or parent_type <> 'mesocycle'
     or new.cycle_type <> 'microcycle'
     or new.starts_on < parent_start
     or new.ends_on > parent_end then
    raise exception 'O microciclo tem de estar dentro das datas de um mesociclo da mesma equipa e época.';
  end if;

  return new;
end;
$$;

revoke all on function private.ensure_planning_cycle_scope() from public, anon, authenticated, service_role;
create trigger planning_cycles_parent_scope
before insert or update on public.planning_cycles
for each row execute function private.ensure_planning_cycle_scope();

alter table public.season_objectives enable row level security;
alter table public.planning_cycles enable row level security;
alter table public.game_models enable row level security;

grant select, insert, update, delete on public.season_objectives, public.planning_cycles, public.game_models to authenticated;
revoke all on public.season_objectives, public.planning_cycles, public.game_models from anon;

create policy season_objectives_scope on public.season_objectives
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));

create policy planning_cycles_scope on public.planning_cycles
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));

create policy game_models_scope on public.game_models
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));

create or replace function public.create_team_season_archive(
  p_source_team_season_id uuid,
  p_name text,
  p_starts_on date,
  p_ends_on date
)
returns table (
  team_season_id uuid,
  season_id uuid,
  season_name text,
  starts_on date,
  ends_on date
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_team_id uuid;
  target_club_id uuid;
  new_season_id uuid;
  new_team_season_id uuid;
begin
  select ts.team_id, t.club_id
  into target_team_id, target_club_id
  from public.team_seasons ts
  join public.teams t on t.id = ts.team_id
  where ts.id = p_source_team_season_id;

  if target_team_id is null
     or not private.can_access_team_season(p_source_team_season_id)
     or not private.is_club_admin(target_club_id) then
    raise exception 'Só a direção pode criar uma época para esta equipa.';
  end if;

  if p_name is null or pg_catalog.btrim(p_name) = '' or p_starts_on is null or p_ends_on <= p_starts_on then
    raise exception 'Indica o nome e um intervalo de datas válido para a época.';
  end if;

  insert into public.seasons (club_id, name, starts_on, ends_on)
  values (target_club_id, pg_catalog.btrim(p_name), p_starts_on, p_ends_on)
  returning id into new_season_id;

  insert into public.team_seasons (team_id, season_id)
  values (target_team_id, new_season_id)
  returning id into new_team_season_id;

  return query
  select new_team_season_id, new_season_id, pg_catalog.btrim(p_name), p_starts_on, p_ends_on;
end;
$$;

revoke all on function public.create_team_season_archive(uuid, text, date, date) from public, anon;
grant execute on function public.create_team_season_archive(uuid, text, date, date) to authenticated;
