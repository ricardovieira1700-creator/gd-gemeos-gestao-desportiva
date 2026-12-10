create or replace function private.can_access_training_library(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_club_id is not null and (
    private.is_club_admin(target_club_id)
    or exists (
      select 1
      from public.team_seasons ts
      join public.teams t on t.id = ts.team_id
      where t.club_id = target_club_id
        and private.can_access_team_season(ts.id)
    )
  );
$$;
revoke all on function private.can_access_training_library(uuid) from public, anon;
grant execute on function private.can_access_training_library(uuid) to authenticated, service_role;

create table public.training_exercise_library (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  title text not null,
  category text not null default 'Técnico-tático',
  objective text not null default '',
  success_criteria text not null default '',
  duration_minutes smallint not null default 10 check (duration_minutes between 1 and 180),
  repetitions text not null default '',
  athlete_count smallint check (athlete_count is null or athlete_count between 1 and 100),
  description text not null,
  spatial_organization text,
  variants text,
  tags text[] not null default '{}',
  board_data jsonb not null default '{"strokes":[],"markers":[]}'::jsonb,
  diagram_path text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  check (pg_catalog.length(pg_catalog.btrim(description)) > 0),
  check (pg_catalog.jsonb_typeof(board_data) = 'object'),
  check (pg_catalog.cardinality(tags) <= 20)
);

create index training_exercise_library_club_title_idx
  on public.training_exercise_library(club_id, title);
alter table public.training_exercises
  drop constraint training_exercises_exercise_order_check,
  add constraint training_exercises_exercise_order_check check (exercise_order between 1 and 30),
  add column library_exercise_id uuid references public.training_exercise_library(id) on delete set null,
  add column phase text not null default 'fundamental' check (phase in ('initial', 'fundamental', 'final')),
  add column category text not null default 'Técnico-tático',
  add column objective text not null default '',
  add column success_criteria text not null default '',
  add column repetitions text not null default '',
  add column athlete_count smallint check (athlete_count is null or athlete_count between 1 and 100),
  add column board_data jsonb not null default '{"strokes":[],"markers":[]}'::jsonb,
  add column actual_duration_minutes smallint check (actual_duration_minutes is null or actual_duration_minutes between 0 and 240),
  add column actual_notes text,
  add constraint training_exercises_board_data_object check (pg_catalog.jsonb_typeof(board_data) = 'object');

alter table public.training_sessions
  add column execution_notes text,
  add column execution_recorded_at timestamptz;

create or replace function private.ensure_training_exercise_library_club()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare session_club_id uuid;
begin
  if new.library_exercise_id is null then return new; end if;
  select t.club_id into session_club_id
  from public.training_sessions s
  join public.team_seasons ts on ts.id = s.team_season_id
  join public.teams t on t.id = ts.team_id
  where s.id = new.training_session_id;
  if not exists (
    select 1 from public.training_exercise_library l
    where l.id = new.library_exercise_id and l.club_id = session_club_id
  ) then raise exception 'O exercício reutilizado tem de pertencer à biblioteca do mesmo clube.'; end if;
  return new;
end;
$$;
revoke all on function private.ensure_training_exercise_library_club() from public, anon, authenticated, service_role;
create trigger training_exercises_library_club_scope
before insert or update on public.training_exercises
for each row execute function private.ensure_training_exercise_library_club();

create or replace function public.replace_training_session_exercises(
  target_training_session_id uuid,
  exercise_rows jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.can_access_training_session(target_training_session_id) then
    raise exception 'Sem permissão para gerir esta ficha de treino.';
  end if;
  if pg_catalog.jsonb_typeof(exercise_rows) <> 'array' or pg_catalog.jsonb_array_length(exercise_rows) > 30 then
    raise exception 'A ficha pode ter no máximo 30 exercícios.';
  end if;
  delete from public.training_exercises where training_session_id = target_training_session_id;
  insert into public.training_exercises (
    training_session_id, exercise_order, title, duration_minutes, description,
    spatial_organization, variants, diagram_path, library_exercise_id, phase, category,
    objective, success_criteria, repetitions, athlete_count, board_data,
    actual_duration_minutes, actual_notes
  )
  select target_training_session_id, item.ordinality::smallint,
    item.value ->> 'title', (item.value ->> 'duration_minutes')::smallint,
    item.value ->> 'description', nullif(item.value ->> 'spatial_organization', ''),
    nullif(item.value ->> 'variants', ''), nullif(item.value ->> 'diagram_path', ''),
    nullif(item.value ->> 'library_exercise_id', '')::uuid,
    coalesce(nullif(item.value ->> 'phase', ''), 'fundamental'),
    coalesce(nullif(item.value ->> 'category', ''), 'Técnico-tático'),
    coalesce(item.value ->> 'objective', ''), coalesce(item.value ->> 'success_criteria', ''),
    coalesce(item.value ->> 'repetitions', ''), nullif(item.value ->> 'athlete_count', '')::smallint,
    coalesce(nullif(item.value -> 'board_data', 'null'::jsonb), '{"markers":[],"strokes":[]}'::jsonb),
    nullif(item.value ->> 'actual_duration_minutes', '')::smallint,
    nullif(item.value ->> 'actual_notes', '')
  from pg_catalog.jsonb_array_elements(exercise_rows) with ordinality as item(value, ordinality);
end;
$$;
revoke all on function public.replace_training_session_exercises(uuid, jsonb) from public, anon;
grant execute on function public.replace_training_session_exercises(uuid, jsonb) to authenticated;

alter table public.club_members
  add column athlete_id uuid unique references public.athletes(id) on delete set null;

create or replace function private.ensure_club_member_athlete_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare linked_name text;
begin
  if new.athlete_id is null then return new; end if;
  select a.full_name into linked_name
  from public.athletes a
  where a.id = new.athlete_id and a.club_id = new.club_id;
  if linked_name is null then
    raise exception 'O atleta associado tem de pertencer ao mesmo clube do sócio.';
  end if;
  new.full_name := linked_name;
  return new;
end;
$$;
revoke all on function private.ensure_club_member_athlete_link() from public, anon, authenticated, service_role;
create trigger club_members_link_athlete
before insert or update of athlete_id, club_id on public.club_members
for each row execute function private.ensure_club_member_athlete_link();

create or replace function private.sync_club_member_athlete_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name is distinct from old.full_name then
    update public.club_members set full_name = new.full_name
    where athlete_id = new.id and club_id = new.club_id;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_club_member_athlete_name() from public, anon, authenticated, service_role;
create trigger athletes_sync_linked_member_name
after update of full_name on public.athletes
for each row execute function private.sync_club_member_athlete_name();

create or replace function private.ensure_training_exercise_library_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.created_by and p.club_id = new.club_id
  ) then raise exception 'O autor tem de pertencer ao mesmo clube da biblioteca.'; end if;
  return new;
end;
$$;
revoke all on function private.ensure_training_exercise_library_scope() from public, anon, authenticated, service_role;
create trigger training_exercise_library_scope
before insert or update on public.training_exercise_library
for each row execute function private.ensure_training_exercise_library_scope();

alter table public.training_exercise_library enable row level security;
revoke all on public.training_exercise_library from anon, authenticated;
grant select, insert, update, delete on public.training_exercise_library to authenticated;
create policy training_exercise_library_read on public.training_exercise_library
for select to authenticated using (private.can_access_training_library(club_id));
create policy training_exercise_library_insert on public.training_exercise_library
for insert to authenticated with check (
  private.can_access_training_library(club_id) and created_by = (select auth.uid())
);
create policy training_exercise_library_update on public.training_exercise_library
for update to authenticated using (
  private.can_access_training_library(club_id)
  and (created_by = (select auth.uid()) or private.is_club_admin(club_id))
) with check (
  private.can_access_training_library(club_id)
  and (created_by = (select auth.uid()) or private.is_club_admin(club_id))
);
create policy training_exercise_library_delete on public.training_exercise_library
for delete to authenticated using (
  private.can_access_training_library(club_id)
  and (created_by = (select auth.uid()) or private.is_club_admin(club_id))
);

create table public.event_availability (
  id uuid primary key default gen_random_uuid(),
  training_session_id uuid references public.training_sessions(id) on delete cascade,
  match_id uuid references public.matches(id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  status text not null check (status in ('available', 'unavailable', 'maybe')),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  updated_at timestamptz not null default now(),
  check ((training_session_id is not null) <> (match_id is not null))
);
create unique index event_availability_training_unique
  on public.event_availability(training_session_id, registration_id) where training_session_id is not null;
create unique index event_availability_match_unique
  on public.event_availability(match_id, registration_id) where match_id is not null;
create index event_availability_registration_idx on public.event_availability(registration_id, updated_at desc);

create or replace function private.ensure_event_availability_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare target_team_season uuid;
begin
  if new.training_session_id is not null then
    select s.team_season_id into target_team_season
    from public.training_sessions s where s.id = new.training_session_id;
  else
    select m.team_season_id into target_team_season
    from public.matches m where m.id = new.match_id;
  end if;
  if target_team_season is null or not exists (
    select 1 from public.registrations r
    where r.id = new.registration_id and r.team_season_id = target_team_season
  ) then raise exception 'O atleta tem de pertencer à equipa e época deste evento.'; end if;
  return new;
end;
$$;
revoke all on function private.ensure_event_availability_scope() from public, anon, authenticated, service_role;
create trigger event_availability_scope
before insert or update on public.event_availability
for each row execute function private.ensure_event_availability_scope();

alter table public.event_availability enable row level security;
revoke all on public.event_availability from anon, authenticated;
grant select, insert, update, delete on public.event_availability to authenticated;
create policy event_availability_training_scope on public.event_availability
for all to authenticated using (
  training_session_id is not null and private.can_access_training_session(training_session_id)
) with check (
  training_session_id is not null and private.can_access_training_session(training_session_id)
  and recorded_by = (select auth.uid())
);
create policy event_availability_match_scope on public.event_availability
for all to authenticated using (
  match_id is not null and private.can_access_match(match_id)
) with check (
  match_id is not null and private.can_access_match(match_id)
  and recorded_by = (select auth.uid())
);

drop policy training_diagrams_read_scope on storage.objects;
create policy training_diagrams_read_scope on storage.objects
for select to authenticated using (
  bucket_id = 'training-diagrams' and case
    when pg_catalog.split_part(name, '/', 1) = 'library'
      and pg_catalog.split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_training_library(pg_catalog.split_part(name, '/', 2)::uuid)
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false end
);
drop policy training_diagrams_insert_scope on storage.objects;
create policy training_diagrams_insert_scope on storage.objects
for insert to authenticated with check (
  bucket_id = 'training-diagrams' and case
    when pg_catalog.split_part(name, '/', 1) = 'library'
      and pg_catalog.split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_training_library(pg_catalog.split_part(name, '/', 2)::uuid)
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false end
);
drop policy training_diagrams_update_scope on storage.objects;
create policy training_diagrams_update_scope on storage.objects
for update to authenticated using (
  bucket_id = 'training-diagrams' and case
    when pg_catalog.split_part(name, '/', 1) = 'library'
      and pg_catalog.split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_training_library(pg_catalog.split_part(name, '/', 2)::uuid)
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false end
) with check (
  bucket_id = 'training-diagrams' and case
    when pg_catalog.split_part(name, '/', 1) = 'library'
      and pg_catalog.split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_training_library(pg_catalog.split_part(name, '/', 2)::uuid)
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false end
);
drop policy training_diagrams_delete_scope on storage.objects;
create policy training_diagrams_delete_scope on storage.objects
for delete to authenticated using (
  bucket_id = 'training-diagrams' and case
    when pg_catalog.split_part(name, '/', 1) = 'library'
      and pg_catalog.split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_training_library(pg_catalog.split_part(name, '/', 2)::uuid)
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.can_access_team_season(pg_catalog.split_part(name, '/', 1)::uuid)
    else false end
);
