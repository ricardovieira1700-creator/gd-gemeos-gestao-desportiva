alter type public.attendance_status add value if not exists 'justified_absence';

create table public.training_venues (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null,
  surface text,
  dimensions text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(name)) > 0),
  unique (club_id, name)
);

create table public.training_macrocycles (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  title text not null,
  starts_on date not null,
  ends_on date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0)
);

create table public.training_periods (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  macrocycle_id uuid not null references public.training_macrocycles(id) on delete cascade,
  period_type text not null check (period_type in ('preparatory', 'competitive', 'transitional')),
  title text not null,
  starts_on date not null,
  ends_on date not null,
  objectives_by_month text not null default '',
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  unique (macrocycle_id, period_type)
);

create table public.training_microcycles (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  macrocycle_id uuid not null references public.training_macrocycles(id) on delete cascade,
  period_id uuid not null references public.training_periods(id) on delete cascade,
  week_number smallint not null check (week_number between 1 and 60),
  title text not null,
  starts_on date not null,
  ends_on date not null,
  opponent text,
  focus text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  unique (period_id, week_number)
);

alter table public.training_sessions
  add column microcycle_id uuid references public.training_microcycles(id) on delete set null,
  add column session_number smallint check (session_number is null or session_number between 1 and 500),
  add column team_variant text check (team_variant is null or team_variant in ('A', 'B', 'C')),
  add column duration_total_minutes smallint check (duration_total_minutes is null or duration_total_minutes between 1 and 240),
  add column primary_coach text,
  add column assistant_coach text,
  add column expected_athletes smallint check (expected_athletes is null or expected_athletes between 0 and 100),
  add column materials text[] not null default '{}',
  add column technical_tactical_objective text,
  add column physical_objective text,
  add column psychosocial_objective text,
  add column initial_duration_minutes smallint check (initial_duration_minutes is null or initial_duration_minutes between 0 and 120),
  add column initial_description text,
  add column initial_space text,
  add column initial_rules text,
  add column final_duration_minutes smallint check (final_duration_minutes is null or final_duration_minutes between 0 and 120),
  add column final_description text,
  add column athlete_feedback text,
  add column post_training_notes text;

create table public.training_exercises (
  id uuid primary key default gen_random_uuid(),
  training_session_id uuid not null references public.training_sessions(id) on delete cascade,
  exercise_order smallint not null check (exercise_order between 1 and 4),
  title text not null,
  duration_minutes smallint not null check (duration_minutes between 1 and 180),
  description text not null,
  spatial_organization text,
  variants text,
  diagram_path text,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  check (pg_catalog.length(pg_catalog.btrim(description)) > 0),
  unique (training_session_id, exercise_order)
);

create index training_venues_club_active_idx on public.training_venues(club_id, active, name);
create index training_macrocycles_team_dates_idx on public.training_macrocycles(team_season_id, starts_on, ends_on);
create index training_periods_team_dates_idx on public.training_periods(team_season_id, starts_on, ends_on);
create index training_microcycles_team_dates_idx on public.training_microcycles(team_season_id, starts_on, ends_on);
create index training_sessions_microcycle_idx on public.training_sessions(microcycle_id, starts_at);
create index training_exercises_session_order_idx on public.training_exercises(training_session_id, exercise_order);

create or replace function private.ensure_training_period_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.training_macrocycles m
    where m.id = new.macrocycle_id
      and m.team_season_id = new.team_season_id
      and new.starts_on >= m.starts_on
      and new.ends_on <= m.ends_on
  ) then
    raise exception 'O período tem de estar dentro do macrociclo da mesma equipa e época.';
  end if;
  return new;
end;
$$;

create trigger training_periods_scope
before insert or update on public.training_periods
for each row execute function private.ensure_training_period_scope();

create or replace function private.ensure_training_microcycle_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.training_periods p
    join public.training_macrocycles m on m.id = p.macrocycle_id
    where p.id = new.period_id
      and p.team_season_id = new.team_season_id
      and p.macrocycle_id = new.macrocycle_id
      and m.team_season_id = new.team_season_id
      and new.starts_on >= p.starts_on
      and new.ends_on <= p.ends_on
  ) then
    raise exception 'O microciclo tem de estar dentro de um período da mesma equipa e época.';
  end if;
  return new;
end;
$$;

create trigger training_microcycles_scope
before insert or update on public.training_microcycles
for each row execute function private.ensure_training_microcycle_scope();

create or replace function private.ensure_training_session_microcycle_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.microcycle_id is not null and not exists (
    select 1 from public.training_microcycles m
    where m.id = new.microcycle_id and m.team_season_id = new.team_season_id
  ) then
    raise exception 'O microciclo tem de pertencer à mesma equipa e época do treino.';
  end if;
  return new;
end;
$$;

create trigger training_sessions_microcycle_scope
before insert or update on public.training_sessions
for each row execute function private.ensure_training_session_microcycle_scope();

revoke all on function private.ensure_training_period_scope() from public, anon, authenticated, service_role;
revoke all on function private.ensure_training_microcycle_scope() from public, anon, authenticated, service_role;
revoke all on function private.ensure_training_session_microcycle_scope() from public, anon, authenticated, service_role;

alter table public.training_venues enable row level security;
alter table public.training_macrocycles enable row level security;
alter table public.training_periods enable row level security;
alter table public.training_microcycles enable row level security;
alter table public.training_exercises enable row level security;

revoke all on public.training_venues, public.training_macrocycles, public.training_periods,
  public.training_microcycles, public.training_exercises from anon, authenticated;
grant select, insert, update, delete on public.training_venues, public.training_macrocycles,
  public.training_periods, public.training_microcycles, public.training_exercises to authenticated;

create policy training_venues_read_scope on public.training_venues
for select using (
  private.is_club_admin(club_id)
  or exists (
    select 1 from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where t.club_id = training_venues.club_id and private.can_access_team_season(ts.id)
  )
);
create policy training_venues_admin_manage on public.training_venues
for all using (private.is_club_admin(club_id))
with check (private.is_club_admin(club_id));

create policy training_macrocycles_scope on public.training_macrocycles
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));
create policy training_periods_scope on public.training_periods
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));
create policy training_microcycles_scope on public.training_microcycles
for all using (private.can_access_team_season(team_season_id))
with check (private.can_access_team_season(team_season_id));
create policy training_exercises_scope on public.training_exercises
for all using (private.can_access_training_session(training_session_id))
with check (private.can_access_training_session(training_session_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('training-diagrams', 'training-diagrams', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

create policy training_diagrams_read_scope on storage.objects
for select to authenticated using (
  bucket_id = 'training-diagrams'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
create policy training_diagrams_insert_scope on storage.objects
for insert to authenticated with check (
  bucket_id = 'training-diagrams'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
create policy training_diagrams_update_scope on storage.objects
for update to authenticated using (
  bucket_id = 'training-diagrams'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
) with check (
  bucket_id = 'training-diagrams'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
create policy training_diagrams_delete_scope on storage.objects
for delete to authenticated using (
  bucket_id = 'training-diagrams'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
