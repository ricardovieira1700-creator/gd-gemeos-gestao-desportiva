create table public.sensitive_access_assignments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  domain text not null check (domain in ('health', 'wellbeing')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (profile_id, team_season_id, domain)
);

create index sensitive_access_scope_idx
  on public.sensitive_access_assignments(profile_id, team_season_id, domain);

create or replace function private.can_access_sensitive_domain(
  target_team_season_id uuid,
  target_domain text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sensitive_access_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.team_season_id = target_team_season_id
      and a.domain = target_domain
      and p.id = (select auth.uid())
      and p.role::text = case target_domain
        when 'health' then 'health_staff'
        when 'wellbeing' then 'wellbeing_staff'
        else ''
      end
  );
$$;

create or replace function private.can_access_sensitive_team_season(target_team_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sensitive_access_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.team_season_id = target_team_season_id
      and p.id = (select auth.uid())
      and (
        (a.domain = 'health' and p.role::text = 'health_staff')
        or (a.domain = 'wellbeing' and p.role::text = 'wellbeing_staff')
      )
  );
$$;

revoke all on function private.can_access_sensitive_domain(uuid, text) from public, anon;
revoke all on function private.can_access_sensitive_team_season(uuid) from public, anon;
grant execute on function private.can_access_sensitive_domain(uuid, text) to authenticated, service_role;
grant execute on function private.can_access_sensitive_team_season(uuid) to authenticated, service_role;

create or replace function private.ensure_sensitive_assignment_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_club_id uuid;
begin
  select p.role::text, t.club_id
  into target_role, target_club_id
  from public.profiles p
  join public.team_seasons ts on ts.id = new.team_season_id
  join public.teams t on t.id = ts.team_id
  where p.id = new.profile_id;

  if target_role is null or target_club_id is null or target_club_id <> new.club_id then
    raise exception 'O profissional e a equipa têm de pertencer ao mesmo clube.';
  end if;
  if (new.domain = 'health' and target_role <> 'health_staff')
     or (new.domain = 'wellbeing' and target_role <> 'wellbeing_staff') then
    raise exception 'O perfil não tem a função correspondente a esta área.';
  end if;

  return new;
end;
$$;

revoke all on function private.ensure_sensitive_assignment_scope() from public, anon, authenticated, service_role;
create trigger sensitive_access_assignment_scope
before insert or update on public.sensitive_access_assignments
for each row execute function private.ensure_sensitive_assignment_scope();

alter table public.sensitive_access_assignments enable row level security;
revoke all on public.sensitive_access_assignments from anon, authenticated;
grant select, insert, delete on public.sensitive_access_assignments to authenticated;

create policy sensitive_access_assignment_read on public.sensitive_access_assignments
for select using (
  profile_id = (select auth.uid())
  or private.is_club_admin(club_id)
);
create policy sensitive_access_assignment_admin_insert on public.sensitive_access_assignments
for insert with check (
  private.is_club_admin(club_id)
  and created_by = (select auth.uid())
);
create policy sensitive_access_assignment_admin_delete on public.sensitive_access_assignments
for delete using (private.is_club_admin(club_id));

alter policy team_seasons_read_scope on public.team_seasons using (
  private.can_access_team_season(id)
  or private.can_access_sensitive_team_season(id)
);
alter policy teams_read_scope on public.teams using (
  private.is_club_admin(club_id)
  or exists (
    select 1 from public.team_seasons ts
    where ts.team_id = teams.id
      and (private.can_access_team_season(ts.id) or private.can_access_sensitive_team_season(ts.id))
  )
);
alter policy seasons_read_scope on public.seasons using (
  private.is_club_admin(club_id)
  or exists (
    select 1 from public.team_seasons ts
    where ts.season_id = seasons.id
      and (private.can_access_team_season(ts.id) or private.can_access_sensitive_team_season(ts.id))
  )
);
alter policy athletes_read_scope on public.athletes using (
  private.is_club_admin(club_id)
  or exists (
    select 1 from public.registrations r
    where r.athlete_id = athletes.id
      and (private.can_access_team_season(r.team_season_id) or private.can_access_sensitive_team_season(r.team_season_id))
  )
);
create policy registrations_sensitive_read on public.registrations
for select using (private.can_access_sensitive_team_season(team_season_id));

create table public.athlete_availability (
  registration_id uuid primary key references public.registrations(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  status text not null check (status in ('available', 'restricted', 'unavailable')),
  coach_restriction text,
  valid_until date,
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  check (coach_restriction is null or pg_catalog.length(pg_catalog.btrim(coach_restriction)) <= 240),
  check (status <> 'restricted' or nullif(pg_catalog.btrim(coach_restriction), '') is not null),
  check (status <> 'available' or (coach_restriction is null and valid_until is null))
);

create or replace function private.ensure_availability_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  registration_team_season_id uuid;
  registration_club_id uuid;
begin
  select r.team_season_id, t.club_id
  into registration_team_season_id, registration_club_id
  from public.registrations r
  join public.team_seasons ts on ts.id = r.team_season_id
  join public.teams t on t.id = ts.team_id
  where r.id = new.registration_id;

  if registration_team_season_id is null
     or registration_team_season_id <> new.team_season_id
     or registration_club_id <> new.club_id then
    raise exception 'O estado de disponibilidade tem de corresponder à inscrição do atleta.';
  end if;

  new.updated_by := (select auth.uid());
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function private.ensure_availability_scope() from public, anon, authenticated, service_role;
create trigger athlete_availability_scope
before insert or update on public.athlete_availability
for each row execute function private.ensure_availability_scope();

alter table public.athlete_availability enable row level security;
revoke all on public.athlete_availability from anon, authenticated;
grant select, insert, update on public.athlete_availability to authenticated;

create policy athlete_availability_read on public.athlete_availability
for select using (
  private.is_club_admin(club_id)
  or private.can_access_team_season(team_season_id)
  or private.can_access_sensitive_domain(team_season_id, 'health')
);
create policy athlete_availability_health_insert on public.athlete_availability
for insert with check (
  private.can_access_sensitive_domain(team_season_id, 'health')
);
create policy athlete_availability_health_update on public.athlete_availability
for update using (
  private.can_access_sensitive_domain(team_season_id, 'health')
) with check (
  private.can_access_sensitive_domain(team_season_id, 'health')
);

create or replace function public.set_athlete_availability(
  p_registration_id uuid,
  p_status text,
  p_coach_restriction text default null,
  p_valid_until date default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_club_id uuid;
  target_team_season_id uuid;
begin
  select t.club_id, r.team_season_id
  into target_club_id, target_team_season_id
  from public.registrations r
  join public.team_seasons ts on ts.id = r.team_season_id
  join public.teams t on t.id = ts.team_id
  where r.id = p_registration_id;

  if target_club_id is null or not private.can_access_sensitive_domain(target_team_season_id, 'health') then
    raise exception 'Só a equipa de saúde atribuída pode alterar a disponibilidade.';
  end if;
  if p_status not in ('available', 'restricted', 'unavailable') then
    raise exception 'Estado de disponibilidade inválido.';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_coach_restriction, ''))) > 240 then
    raise exception 'A instrução para o treinador deve ter até 240 caracteres.';
  end if;
  if p_status = 'restricted' and nullif(pg_catalog.btrim(p_coach_restriction), '') is null then
    raise exception 'Indica a restrição necessária para a equipa técnica.';
  end if;
  if p_status = 'available' and (nullif(pg_catalog.btrim(p_coach_restriction), '') is not null or p_valid_until is not null) then
    raise exception 'Um atleta disponível não pode ter uma restrição ativa.';
  end if;

  insert into public.athlete_availability (
    registration_id, club_id, team_season_id, status, coach_restriction, valid_until, updated_by
  ) values (
    p_registration_id,
    target_club_id,
    target_team_season_id,
    p_status,
    nullif(pg_catalog.btrim(p_coach_restriction), ''),
    p_valid_until,
    (select auth.uid())
  )
  on conflict (registration_id) do update
  set status = excluded.status,
      coach_restriction = excluded.coach_restriction,
      valid_until = excluded.valid_until,
      updated_by = (select auth.uid()),
      updated_at = pg_catalog.now();
end;
$$;

revoke all on function public.set_athlete_availability(uuid, text, text, date) from public, anon;
grant execute on function public.set_athlete_availability(uuid, text, text, date) to authenticated;

-- The old injury flag remains readable as a legacy status; team staff may not change it.
revoke update on public.registrations from authenticated;
grant update (shirt_number, position, active) on public.registrations to authenticated;

create or replace function public.update_athlete_registration(
  p_registration_id uuid,
  p_full_name text,
  p_shirt_number smallint,
  p_position text,
  p_injured boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_team_season_id uuid;
  target_athlete_id uuid;
begin
  select r.team_season_id, r.athlete_id
  into target_team_season_id, target_athlete_id
  from public.registrations r
  where r.id = p_registration_id;

  if target_athlete_id is null or not private.can_access_team_season(target_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;
  if p_full_name is null or pg_catalog.btrim(p_full_name) = '' then
    raise exception 'O nome do atleta é obrigatório.';
  end if;

  update public.athletes
  set full_name = pg_catalog.btrim(p_full_name)
  where id = target_athlete_id;

  update public.registrations
  set shirt_number = p_shirt_number,
      position = nullif(pg_catalog.btrim(p_position), '')
  where id = p_registration_id;
end;
$$;
