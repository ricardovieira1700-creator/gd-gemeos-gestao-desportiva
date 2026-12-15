-- Add the sports director role and bind account administration to the primary account.
alter type public.app_role add value if not exists 'director_sport';

alter table public.profiles drop constraint if exists profiles_staff_roles_only;
alter table public.profiles
  add constraint profiles_staff_roles_only
  check (role::text in (
    'admin', 'director_sport', 'secretary', 'fiscal', 'coordinator',
    'coach', 'health_staff', 'wellbeing_staff'
  ));

create or replace function private.can_access_team_season(target_team_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    join public.profiles p on p.club_id = t.club_id
    where ts.id = target_team_season_id
      and p.id = (select auth.uid())
      and p.is_active
      and (
        p.role::text in ('admin', 'director_sport')
        or (
          p.role::text in ('coach', 'coordinator')
          and exists (
            select 1 from public.team_assignments ta
            where ta.profile_id = p.id
              and ta.team_season_id = ts.id
          )
        )
      )
  );
$$;

-- The RPC is service-role-only, but still verifies the immutable primary UID itself.
create or replace function public.update_staff_membership(
  p_club_id uuid,
  p_target_user_id uuid,
  p_actor_id uuid,
  p_full_name text,
  p_role text,
  p_is_active boolean,
  p_team_season_ids uuid[] default '{}'::uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active boolean;
  active_admin_count integer;
  distinct_assignment_count integer;
begin
  if p_actor_id <> '565e3d28-60ca-4e92-a627-d6b8ca846b2c'::uuid
     or not exists (
       select 1 from public.profiles p
       where p.id = p_actor_id and p.club_id = p_club_id
         and p.role::text = 'admin' and p.is_active
     ) then
    raise exception 'Só a conta principal autorizada pode gerir utilizadores.';
  end if;

  if p_role is null or p_role not in (
       'admin', 'director_sport', 'secretary', 'fiscal', 'coordinator',
       'coach', 'health_staff', 'wellbeing_staff'
     )
     or p_full_name is null
     or pg_catalog.length(pg_catalog.btrim(p_full_name)) not between 1 and 120 then
    raise exception 'Os dados da conta não são válidos.';
  end if;

  if coalesce(pg_catalog.cardinality(p_team_season_ids), 0) > 20 then
    raise exception 'Podes associar a conta a um máximo de 20 equipas.';
  end if;
  select count(distinct team_season_id)::integer
    into distinct_assignment_count
  from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(team_season_id);

  if distinct_assignment_count <> coalesce(pg_catalog.cardinality(p_team_season_ids), 0) then
    raise exception 'A lista de equipas contém associações repetidas.';
  end if;
  if p_role not in ('coach', 'coordinator') and distinct_assignment_count > 0 then
    raise exception 'Só treinadores e coordenadores podem ser associados a equipas.';
  end if;
  if exists (
    select 1
    from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(id)
    where not exists (
      select 1 from public.team_seasons ts
      join public.teams t on t.id = ts.team_id
      where ts.id = selected.id and t.club_id = p_club_id
    )
  ) then
    raise exception 'Uma ou mais equipas não pertencem a este clube.';
  end if;

  select p.role::text, p.is_active into target_role, target_active
  from public.profiles p
  where p.id = p_target_user_id and p.club_id = p_club_id
  for update;
  if target_role is null then
    raise exception 'A conta não pertence a este clube.';
  end if;
  if p_target_user_id = p_actor_id and (p_role <> 'admin' or not p_is_active) then
    raise exception 'Não podes retirar a tua própria função de direção nem desativar a tua conta.';
  end if;

  if target_role = 'admin' and target_active and (p_role <> 'admin' or not p_is_active) then
    perform p.id from public.profiles p
    where p.club_id = p_club_id and p.role::text = 'admin' and p.is_active
    order by p.id for update;
    select count(*)::integer into active_admin_count
    from public.profiles p
    where p.club_id = p_club_id and p.role::text = 'admin' and p.is_active;
    if active_admin_count <= 1 then
      raise exception 'O clube tem de manter pelo menos uma conta de direção ativa.';
    end if;
  end if;

  update public.profiles
  set full_name = pg_catalog.btrim(p_full_name),
      role = p_role::public.app_role,
      is_active = p_is_active
  where id = p_target_user_id and club_id = p_club_id;

  if not p_is_active and target_role = p_role and p_role in ('coach', 'coordinator') then
    return;
  end if;

  delete from public.team_assignments where profile_id = p_target_user_id;
  if p_is_active and p_role in ('coach', 'coordinator') then
    insert into public.team_assignments(profile_id, team_season_id)
    select p_target_user_id, selected.id
    from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(id);
  end if;
end;
$$;

revoke all on function public.update_staff_membership(uuid, uuid, uuid, text, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.update_staff_membership(uuid, uuid, uuid, text, text, boolean, uuid[]) to service_role;

-- Prevent service-role account creation from assigning a coach to another club's team.
create or replace function private.ensure_team_assignment_role_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active boolean;
  profile_club_id uuid;
  team_club_id uuid;
begin
  select p.role::text, p.is_active, p.club_id, t.club_id
    into target_role, target_active, profile_club_id, team_club_id
  from public.profiles p
  join public.team_seasons ts on ts.id = new.team_season_id
  join public.teams t on t.id = ts.team_id
  where p.id = new.profile_id;

  if target_role is null or profile_club_id is null or team_club_id is null
     or profile_club_id <> team_club_id or not target_active
     or target_role not in ('coach', 'coordinator') then
    raise exception 'Só treinadores e coordenadores ativos podem ser associados a equipas do seu clube.';
  end if;

  return new;
end;
$$;
