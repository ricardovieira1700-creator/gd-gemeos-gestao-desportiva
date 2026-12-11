do $$
declare
  club_uuid uuid;
  team_season_uuid uuid;
  admin_uuid constant uuid := 'bd000000-0000-4000-8000-00000000000d';
  coach_uuid constant uuid := 'be000000-0000-4000-8000-00000000000e';
begin
  select id into club_uuid from public.clubs where slug = 'gd-gemeos';
  select ts.id into team_season_uuid
  from public.team_seasons ts join public.teams t on t.id = ts.team_id
  join public.seasons s on s.id = ts.season_id
  where t.club_id = club_uuid and t.name = 'Sénior' and s.name = '2026/2027';
  if club_uuid is null or team_season_uuid is null then raise exception 'Fixture Sénior em falta.'; end if;

  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values
    (admin_uuid, 'authenticated', 'authenticated', 'staff-lifecycle-admin@example.test', '', now(), now(), now()),
    (coach_uuid, 'authenticated', 'authenticated', 'staff-lifecycle-coach@example.test', '', now(), now(), now())
  on conflict (id) do nothing;
  insert into public.profiles(id, club_id, full_name, role, is_active)
  values
    (admin_uuid, club_uuid, 'Admin ciclo teste', 'admin', true),
    (coach_uuid, club_uuid, 'Treinador ciclo teste', 'coach', true)
  on conflict (id) do update set club_id = excluded.club_id, role = excluded.role, is_active = excluded.is_active;
  insert into public.team_assignments(profile_id, team_season_id)
  values (coach_uuid, team_season_uuid) on conflict (profile_id, team_season_id) do nothing;

  perform public.update_staff_membership(club_uuid, coach_uuid, admin_uuid, 'Treinador ciclo teste', 'coach', false, array[team_season_uuid]);
  if (select is_active from public.profiles where id = coach_uuid) is not false then
    raise exception 'A desativação não marcou o perfil como inativo.';
  end if;
  if not exists (select 1 from public.team_assignments where profile_id = coach_uuid and team_season_id = team_season_uuid) then
    raise exception 'A desativação perdeu as equipas necessárias para reativar a conta.';
  end if;
  perform pg_catalog.set_config('request.jwt.claim.sub', coach_uuid::text, true);
  if private.can_access_team_season(team_season_uuid) then
    raise exception 'A conta desativada continua a aceder à equipa.';
  end if;

  perform public.update_staff_membership(club_uuid, coach_uuid, admin_uuid, 'Treinador ciclo teste', 'coach', true, array[team_season_uuid]);
  if (select is_active from public.profiles where id = coach_uuid) is not true then
    raise exception 'A reativação não ativou o perfil.';
  end if;
  if not private.can_access_team_season(team_season_uuid) then
    raise exception 'A reativação não restaurou a equipa atribuída.';
  end if;

  delete from public.team_assignments where profile_id = coach_uuid;
  delete from public.profiles where id in (admin_uuid, coach_uuid);
  delete from auth.users where id in (admin_uuid, coach_uuid);
end;
$$;
