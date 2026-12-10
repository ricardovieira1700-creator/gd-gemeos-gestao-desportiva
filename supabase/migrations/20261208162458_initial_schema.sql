create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'coach');
create type public.attendance_status as enum (
  'pending',
  'present',
  'conditioned',
  'injured',
  'disciplinary_absence',
  'unexcused_absence'
);
create type public.match_status as enum ('scheduled', 'live', 'finished');
create type public.squad_role as enum ('called_up', 'starter', 'substitute');
create type public.match_event_type as enum (
  'goal',
  'own_goal',
  'opponent_goal',
  'assist',
  'yellow_card',
  'red_card',
  'substitution',
  'note'
);

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  timezone text not null default 'Europe/Lisbon',
  created_at timestamptz not null default now()
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  unique (club_id, name),
  check (ends_on > starts_on)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null,
  category text not null default 'Sénior',
  created_at timestamptz not null default now(),
  unique (club_id, name)
);

create table public.team_seasons (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (team_id, season_id)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  full_name text not null,
  role public.app_role not null,
  created_at timestamptz not null default now()
);

create table public.team_assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (profile_id, team_season_id)
);

create table public.athletes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  full_name text not null,
  date_of_birth date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  shirt_number smallint check (shirt_number between 1 and 99),
  position text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (athlete_id, team_season_id)
);

create table public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  title text not null default 'Treino',
  starts_at timestamptz not null,
  ends_at timestamptz,
  venue text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  training_session_id uuid not null references public.training_sessions(id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  status public.attendance_status not null default 'pending',
  note text,
  marked_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (training_session_id, registration_id)
);

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (team_season_id, name)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  competition_id uuid references public.competitions(id) on delete set null,
  opponent text not null,
  is_home boolean not null default true,
  kickoff_at timestamptz not null,
  venue text,
  meeting_point text,
  arrival_at timestamptz,
  period_count smallint not null default 2 check (period_count between 1 and 4),
  period_length_minutes smallint not null default 45 check (period_length_minutes between 1 and 120),
  status public.match_status not null default 'scheduled',
  home_score smallint not null default 0 check (home_score >= 0),
  away_score smallint not null default 0 check (away_score >= 0),
  actual_duration_seconds integer check (actual_duration_seconds is null or actual_duration_seconds >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.match_squad (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  squad_role public.squad_role not null default 'called_up',
  is_captain boolean not null default false,
  created_at timestamptz not null default now(),
  unique (match_id, registration_id)
);

create unique index match_squad_one_captain
  on public.match_squad(match_id)
  where is_captain;

create table public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  sequence_number bigint generated by default as identity not null,
  elapsed_seconds integer not null check (elapsed_seconds >= 0),
  event_type public.match_event_type not null,
  athlete_registration_id uuid references public.registrations(id) on delete set null,
  related_registration_id uuid references public.registrations(id) on delete set null,
  local_event_id uuid,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (match_id, sequence_number),
  unique (match_id, local_event_id)
);

create table public.match_notes (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  coach_note text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (match_id, created_by)
);

create table public.athlete_match_reviews (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  technical_rating numeric(3, 1) check (technical_rating between 0 and 10),
  tactical_rating numeric(3, 1) check (tactical_rating between 0 and 10),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (match_id, registration_id, created_by)
);

create or replace function public.ensure_team_season_club()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  team_club uuid;
  season_club uuid;
begin
  select club_id into team_club from public.teams where id = new.team_id;
  select club_id into season_club from public.seasons where id = new.season_id;
  if team_club is null or season_club is null or team_club <> season_club then
    raise exception 'A equipa e a época têm de pertencer ao mesmo clube.';
  end if;
  return new;
end;
$$;

create trigger team_seasons_same_club
before insert or update on public.team_seasons
for each row execute function public.ensure_team_season_club();

create or replace function public.ensure_registration_club()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  athlete_club uuid;
  team_club uuid;
begin
  select club_id into athlete_club from public.athletes where id = new.athlete_id;
  select t.club_id into team_club
  from public.team_seasons ts join public.teams t on t.id = ts.team_id
  where ts.id = new.team_season_id;
  if athlete_club is null or team_club is null or athlete_club <> team_club then
    raise exception 'O atleta e a inscrição têm de pertencer ao mesmo clube.';
  end if;
  return new;
end;
$$;

create trigger registrations_same_club
before insert or update on public.registrations
for each row execute function public.ensure_registration_club();

create or replace function public.ensure_assignment_club()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_club uuid;
  team_club uuid;
begin
  select club_id into profile_club from public.profiles where id = new.profile_id;
  select t.club_id into team_club
  from public.team_seasons ts join public.teams t on t.id = ts.team_id
  where ts.id = new.team_season_id;
  if profile_club is null or team_club is null or profile_club <> team_club then
    raise exception 'O utilizador e a equipa têm de pertencer ao mesmo clube.';
  end if;
  return new;
end;
$$;

create trigger team_assignments_same_club
before insert or update on public.team_assignments
for each row execute function public.ensure_assignment_club();

create or replace function public.ensure_match_competition_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.competition_id is not null and not exists (
    select 1 from public.competitions c
    where c.id = new.competition_id and c.team_season_id = new.team_season_id
  ) then
    raise exception 'A competição tem de pertencer à equipa e época do jogo.';
  end if;
  return new;
end;
$$;

create trigger matches_competition_scope
before insert or update on public.matches
for each row execute function public.ensure_match_competition_scope();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger athletes_touch_updated_at
before update on public.athletes
for each row execute function public.touch_updated_at();

create trigger attendance_touch_updated_at
before update on public.attendance
for each row execute function public.touch_updated_at();

create trigger match_notes_touch_updated_at
before update on public.match_notes
for each row execute function public.touch_updated_at();

create or replace function public.ensure_event_registration_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  expected_team_season uuid;
begin
  if tg_table_name = 'attendance' then
    select team_season_id into expected_team_season
    from public.training_sessions where id = new.training_session_id;
  elsif tg_table_name = 'match_squad' or tg_table_name = 'match_events' or tg_table_name = 'athlete_match_reviews' then
    select team_season_id into expected_team_season
    from public.matches where id = new.match_id;
  end if;

  if tg_table_name in ('attendance', 'match_squad', 'athlete_match_reviews') then
    if new.registration_id is not null then
      if not exists (
        select 1 from public.registrations r
        where r.id = new.registration_id and r.team_season_id = expected_team_season
      ) then
        raise exception 'O atleta não pertence à equipa desta atividade.';
      end if;
    end if;
  end if;

  if tg_table_name = 'match_events' and new.athlete_registration_id is not null then
    if not exists (
      select 1 from public.registrations r
      where r.id = new.athlete_registration_id and r.team_season_id = expected_team_season
    ) then
      raise exception 'O atleta não pertence à equipa deste jogo.';
    end if;
  end if;

  if tg_table_name = 'match_events' and new.related_registration_id is not null then
    if not exists (
      select 1 from public.registrations r
      where r.id = new.related_registration_id and r.team_season_id = expected_team_season
    ) then
      raise exception 'O atleta relacionado não pertence à equipa deste jogo.';
    end if;
  end if;

  return new;
end;
$$;

create trigger attendance_registration_scope
before insert or update on public.attendance
for each row execute function public.ensure_event_registration_scope();

create trigger match_squad_registration_scope
before insert or update on public.match_squad
for each row execute function public.ensure_event_registration_scope();

create trigger match_events_registration_scope
before insert or update on public.match_events
for each row execute function public.ensure_event_registration_scope();

create trigger athlete_match_reviews_registration_scope
before insert or update on public.athlete_match_reviews
for each row execute function public.ensure_event_registration_scope();

create or replace function public.create_athlete_registration(
  p_team_season_id uuid,
  p_full_name text,
  p_shirt_number smallint default null,
  p_position text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  target_club_id uuid;
  new_athlete_id uuid;
  new_registration_id uuid;
begin
  select t.club_id into target_club_id
  from public.team_seasons ts
  join public.teams t on t.id = ts.team_id
  where ts.id = p_team_season_id;

  if target_club_id is null or not public.can_access_team_season(p_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;

  insert into public.athletes (club_id, full_name)
  values (target_club_id, trim(p_full_name))
  returning id into new_athlete_id;

  insert into public.registrations (athlete_id, team_season_id, shirt_number, position)
  values (new_athlete_id, p_team_season_id, p_shirt_number, nullif(trim(p_position), ''))
  returning id into new_registration_id;

  return new_registration_id;
end;
$$;

revoke all on function public.create_athlete_registration(uuid, text, smallint, text) from public, anon;
grant execute on function public.create_athlete_registration(uuid, text, smallint, text) to authenticated;

create or replace function public.recalculate_match_score(target_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  is_home_match boolean;
  team_goals integer;
  own_goals integer;
begin
  select is_home into is_home_match from public.matches where id = target_match_id;
  if is_home_match is null then return; end if;

  select
    count(*) filter (where event_type = 'goal'),
    count(*) filter (where event_type in ('own_goal', 'opponent_goal'))
  into team_goals, own_goals
  from public.match_events
  where match_id = target_match_id;

  if is_home_match then
    update public.matches
    set home_score = team_goals, away_score = own_goals
    where id = target_match_id;
  else
    update public.matches
    set away_score = team_goals, home_score = own_goals
    where id = target_match_id;
  end if;
end;
$$;

create or replace function public.match_event_score_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recalculate_match_score(coalesce(new.match_id, old.match_id));
  return null;
end;
$$;

create trigger match_event_score
after insert or update or delete on public.match_events
for each row execute function public.match_event_score_trigger();

create index training_sessions_team_start_idx on public.training_sessions(team_season_id, starts_at);
create index matches_team_kickoff_idx on public.matches(team_season_id, kickoff_at);
create index registrations_team_active_idx on public.registrations(team_season_id, active, shirt_number);
create index match_events_match_time_idx on public.match_events(match_id, elapsed_seconds, sequence_number);

create or replace function public.is_club_admin(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.club_id = target_club_id
      and p.role = 'admin'
  );
$$;

create or replace function public.can_access_team_season(target_team_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    join public.profiles p on p.club_id = t.club_id
    where ts.id = target_team_season_id
      and p.id = auth.uid()
      and (
        p.role = 'admin'
        or exists (
          select 1
          from public.team_assignments ta
          where ta.profile_id = p.id
            and ta.team_season_id = ts.id
        )
      )
  );
$$;

create or replace function public.can_access_training_session(target_training_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.training_sessions ts
    where ts.id = target_training_id
      and public.can_access_team_season(ts.team_season_id)
  );
$$;

create or replace function public.can_access_match(target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.matches m
    where m.id = target_match_id
      and public.can_access_team_season(m.team_season_id)
  );
$$;

create or replace function public.set_match_captain(
  target_match_id uuid,
  target_registration_id uuid
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not public.can_access_match(target_match_id) then
    raise exception 'Sem permissão para gerir este jogo.';
  end if;

  update public.match_squad
  set is_captain = false
  where match_id = target_match_id;

  update public.match_squad
  set is_captain = true
  where match_id = target_match_id
    and registration_id = target_registration_id;

  if not found then
    raise exception 'O capitão tem de pertencer à convocatória.';
  end if;
end;
$$;

revoke all on function public.set_match_captain(uuid, uuid) from public, anon;
grant execute on function public.set_match_captain(uuid, uuid) to authenticated;

create or replace function public.can_access_registration(target_registration_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.registrations r
    where r.id = target_registration_id
      and public.can_access_team_season(r.team_season_id)
  );
$$;

revoke all on function public.is_club_admin(uuid) from public, anon;
grant execute on function public.is_club_admin(uuid) to authenticated, service_role;
revoke all on function public.can_access_team_season(uuid) from public, anon;
grant execute on function public.can_access_team_season(uuid) to authenticated, service_role;
revoke all on function public.can_access_training_session(uuid) from public, anon;
grant execute on function public.can_access_training_session(uuid) to authenticated, service_role;
revoke all on function public.can_access_match(uuid) from public, anon;
grant execute on function public.can_access_match(uuid) to authenticated, service_role;
revoke all on function public.can_access_registration(uuid) from public, anon;
grant execute on function public.can_access_registration(uuid) to authenticated, service_role;
revoke all on function public.recalculate_match_score(uuid) from public, anon, authenticated;
revoke all on function public.ensure_team_season_club() from public, anon;
grant execute on function public.ensure_team_season_club() to authenticated, service_role;
revoke all on function public.ensure_registration_club() from public, anon;
grant execute on function public.ensure_registration_club() to authenticated, service_role;
revoke all on function public.ensure_assignment_club() from public, anon;
grant execute on function public.ensure_assignment_club() to authenticated, service_role;
revoke all on function public.ensure_match_competition_scope() from public, anon;
grant execute on function public.ensure_match_competition_scope() to authenticated, service_role;
revoke all on function public.ensure_event_registration_scope() from public, anon;
grant execute on function public.ensure_event_registration_scope() to authenticated, service_role;
revoke all on function public.match_event_score_trigger() from public, anon;
grant execute on function public.match_event_score_trigger() to authenticated, service_role;

alter table public.clubs enable row level security;
alter table public.seasons enable row level security;
alter table public.teams enable row level security;
alter table public.team_seasons enable row level security;
alter table public.profiles enable row level security;
alter table public.team_assignments enable row level security;
alter table public.athletes enable row level security;
alter table public.registrations enable row level security;
alter table public.training_sessions enable row level security;
alter table public.attendance enable row level security;
alter table public.competitions enable row level security;
alter table public.matches enable row level security;
alter table public.match_squad enable row level security;
alter table public.match_events enable row level security;
alter table public.match_notes enable row level security;
alter table public.athlete_match_reviews enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.clubs,
  public.seasons,
  public.teams,
  public.team_seasons,
  public.profiles,
  public.team_assignments,
  public.athletes,
  public.registrations,
  public.training_sessions,
  public.attendance,
  public.competitions,
  public.matches,
  public.match_squad,
  public.match_events,
  public.match_notes,
  public.athlete_match_reviews
to authenticated;
revoke all on
  public.clubs,
  public.seasons,
  public.teams,
  public.team_seasons,
  public.profiles,
  public.team_assignments,
  public.athletes,
  public.registrations,
  public.training_sessions,
  public.attendance,
  public.competitions,
  public.matches,
  public.match_squad,
  public.match_events,
  public.match_notes,
  public.athlete_match_reviews
from anon;

create policy clubs_read_member on public.clubs
for select using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.club_id = clubs.id)
);
create policy clubs_update_admin on public.clubs
for update using (public.is_club_admin(id)) with check (public.is_club_admin(id));

create policy seasons_read_scope on public.seasons
for select using (
  public.is_club_admin(club_id)
  or exists (
    select 1 from public.team_seasons ts
    where ts.season_id = seasons.id and public.can_access_team_season(ts.id)
  )
);
create policy seasons_admin_manage on public.seasons
for all using (public.is_club_admin(club_id))
with check (public.is_club_admin(club_id));

create policy teams_read_scope on public.teams
for select using (
  public.is_club_admin(club_id)
  or exists (
    select 1 from public.team_seasons ts
    where ts.team_id = teams.id and public.can_access_team_season(ts.id)
  )
);
create policy teams_admin_manage on public.teams
for all using (public.is_club_admin(club_id))
with check (public.is_club_admin(club_id));

create policy team_seasons_read_scope on public.team_seasons
for select using (public.can_access_team_season(id));
create policy team_seasons_admin_manage on public.team_seasons
for all using (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id and public.is_club_admin(t.club_id)
  )
)
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_seasons.team_id and public.is_club_admin(t.club_id)
  )
);

create policy profiles_read_self_or_admin on public.profiles
for select using (id = auth.uid() or public.is_club_admin(club_id));
create policy profiles_admin_manage on public.profiles
for all using (public.is_club_admin(club_id))
with check (public.is_club_admin(club_id));

create policy team_assignments_read_scope on public.team_assignments
for select using (
  profile_id = auth.uid()
  or public.can_access_team_season(team_season_id)
);
create policy team_assignments_admin_manage on public.team_assignments
for all using (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and public.is_club_admin(t.club_id)
  )
)
with check (
  exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where ts.id = team_assignments.team_season_id
      and public.is_club_admin(t.club_id)
  )
);

create policy athletes_read_scope on public.athletes
for select using (
  public.is_club_admin(club_id)
  or exists (
    select 1 from public.registrations r
    where r.athlete_id = athletes.id and public.can_access_team_season(r.team_season_id)
  )
);
create policy athletes_insert_scope on public.athletes
for insert with check (
  public.is_club_admin(club_id)
  or exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    where t.club_id = athletes.club_id
      and public.can_access_team_season(ts.id)
  )
);
create policy athletes_update_scope on public.athletes
for update using (
  public.is_club_admin(club_id)
  or exists (
    select 1 from public.registrations r
    where r.athlete_id = athletes.id and public.can_access_team_season(r.team_season_id)
  )
)
with check (
  public.is_club_admin(club_id)
  or exists (
    select 1 from public.registrations r
    where r.athlete_id = athletes.id and public.can_access_team_season(r.team_season_id)
  )
);

create policy registrations_scope on public.registrations
for all using (public.can_access_team_season(team_season_id))
with check (public.can_access_team_season(team_season_id));

create policy training_sessions_scope on public.training_sessions
for all using (public.can_access_team_season(team_season_id))
with check (public.can_access_team_season(team_season_id));

create policy attendance_scope on public.attendance
for all using (public.can_access_training_session(training_session_id))
with check (
  public.can_access_training_session(training_session_id)
  and public.can_access_registration(registration_id)
);

create policy competitions_scope on public.competitions
for all using (public.can_access_team_season(team_season_id))
with check (public.can_access_team_season(team_season_id));

create policy matches_scope on public.matches
for all using (public.can_access_team_season(team_season_id))
with check (public.can_access_team_season(team_season_id));

create policy match_squad_scope on public.match_squad
for all using (public.can_access_match(match_id))
with check (
  public.can_access_match(match_id)
  and public.can_access_registration(registration_id)
);

create policy match_events_scope on public.match_events
for all using (public.can_access_match(match_id))
with check (
  public.can_access_match(match_id)
  and (
    athlete_registration_id is null
    or public.can_access_registration(athlete_registration_id)
  )
  and (
    related_registration_id is null
    or public.can_access_registration(related_registration_id)
  )
);

create policy match_notes_scope on public.match_notes
for all using (public.can_access_match(match_id))
with check (public.can_access_match(match_id));

create policy athlete_match_reviews_scope on public.athlete_match_reviews
for all using (public.can_access_match(match_id))
with check (
  public.can_access_match(match_id)
  and public.can_access_registration(registration_id)
);

insert into public.clubs (name, slug, timezone)
values ('GD Gémeos', 'gd-gemeos', 'Europe/Lisbon')
on conflict (slug) do nothing;

insert into public.seasons (club_id, name, starts_on, ends_on)
select c.id, '2026/2027', date '2026-07-01', date '2027-06-30'
from public.clubs c
where c.slug = 'gd-gemeos'
on conflict (club_id, name) do nothing;

insert into public.teams (club_id, name, category)
select c.id, 'Sénior', 'Sénior'
from public.clubs c
where c.slug = 'gd-gemeos'
on conflict (club_id, name) do nothing;

insert into public.team_seasons (team_id, season_id)
select t.id, s.id
from public.teams t
join public.clubs c on c.id = t.club_id
join public.seasons s on s.club_id = c.id and s.name = '2026/2027'
where c.slug = 'gd-gemeos' and t.name = 'Sénior'
on conflict (team_id, season_id) do nothing;
