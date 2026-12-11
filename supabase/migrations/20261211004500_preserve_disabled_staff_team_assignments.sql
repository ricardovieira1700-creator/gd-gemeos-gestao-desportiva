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
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor_id and p.club_id = p_club_id
      and p.role::text = 'admin' and p.is_active
  ) then
    raise exception 'Sem permissão para gerir contas deste clube.';
  end if;

  if p_role is null or p_role not in ('admin', 'secretary', 'fiscal', 'coordinator', 'coach', 'health_staff', 'wellbeing_staff')
     or p_full_name is null or pg_catalog.length(pg_catalog.btrim(p_full_name)) not between 1 and 120 then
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
