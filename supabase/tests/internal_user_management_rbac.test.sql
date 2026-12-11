begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);

do $$
declare
  club_uuid uuid;
  season_uuid uuid;
  senior_team_season_uuid uuid;
begin
  select id into club_uuid from public.clubs where slug = 'gd-gemeos';
  select id into season_uuid from public.seasons where club_id = club_uuid and name = '2026/2027';
  select ts.id into senior_team_season_uuid
  from public.team_seasons ts
  join public.teams t on t.id = ts.team_id
  where t.club_id = club_uuid and t.name = 'Sénior' and ts.season_id = season_uuid;

  if club_uuid is null or season_uuid is null or senior_team_season_uuid is null then
    raise exception 'Fixture do clube ou da equipa Sénior em falta.';
  end if;

  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values
    ('b1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'rbac-admin@example.test', '', now(), now(), now()),
    ('b2000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'rbac-secretary@example.test', '', now(), now(), now()),
    ('b3000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'rbac-fiscal@example.test', '', now(), now(), now()),
    ('b4000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'rbac-coordinator@example.test', '', now(), now(), now()),
    ('b5000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'rbac-coach@example.test', '', now(), now(), now()),
    ('b6000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'rbac-disabled-admin@example.test', '', now(), now(), now())
  on conflict (id) do nothing;

  insert into public.profiles (id, club_id, full_name, role, is_active)
  values
    ('b1000000-0000-4000-8000-000000000001', club_uuid, 'Admin RLS teste', 'admin', true),
    ('b2000000-0000-4000-8000-000000000002', club_uuid, 'Secretaria RLS teste', 'secretary', true),
    ('b3000000-0000-4000-8000-000000000003', club_uuid, 'Fiscal RLS teste', 'fiscal', true),
    ('b4000000-0000-4000-8000-000000000004', club_uuid, 'Coordenador RLS teste', 'coordinator', true),
    ('b5000000-0000-4000-8000-000000000005', club_uuid, 'Treinador RLS teste', 'coach', true),
    ('b6000000-0000-4000-8000-000000000006', club_uuid, 'Admin desativado RLS teste', 'admin', false)
  on conflict (id) do update set club_id = excluded.club_id, role = excluded.role, is_active = excluded.is_active;

  insert into public.teams (id, club_id, name, category)
  values ('b7000000-0000-4000-8000-000000000007', club_uuid, 'RBAC Teste', 'Teste')
  on conflict (id) do nothing;
  insert into public.team_seasons (id, team_id, season_id)
  values ('b8000000-0000-4000-8000-000000000008', 'b7000000-0000-4000-8000-000000000007', season_uuid)
  on conflict (id) do nothing;
  insert into public.team_assignments (profile_id, team_season_id)
  values ('b4000000-0000-4000-8000-000000000004', senior_team_season_uuid)
  on conflict (profile_id, team_season_id) do nothing;

  perform pg_catalog.set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);
  insert into public.club_members (id, club_id, full_name, member_type)
  values ('b9000000-0000-4000-8000-000000000009', club_uuid, 'Sócio RLS teste', 'other')
  on conflict (id) do nothing;
  insert into public.membership_dues (id, club_id, member_id, season_id, description, amount, due_date)
  values ('ba000000-0000-4000-8000-00000000000a', club_uuid, 'b9000000-0000-4000-8000-000000000009', season_uuid, 'Quota RLS teste', 100, current_date)
  on conflict (id) do nothing;
  insert into public.member_payments (id, club_id, membership_due_id, amount, method, received_by)
  values ('bb000000-0000-4000-8000-00000000000b', club_uuid, 'ba000000-0000-4000-8000-00000000000a', 25, 'transfer', 'b1000000-0000-4000-8000-000000000001')
  on conflict (id) do nothing;
  insert into public.club_expenses (id, club_id, description, category, amount, incurred_on)
  values ('bc000000-0000-4000-8000-00000000000c', club_uuid, 'Despesa RLS teste', 'other', 10, current_date)
  on conflict (id) do nothing;
end;
$$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.team_seasons ts join public.teams t on t.id = ts.team_id where t.name in ('Sénior', 'RBAC Teste')), 2, 'direção ativa vê as equipas do clube');
select ok(private.is_club_admin((select id from public.clubs where slug = 'gd-gemeos')), 'direção ativa mantém gestão do clube');

reset role;
select set_config('request.jwt.claim.sub', 'b4000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims', '{"sub":"b4000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.team_seasons ts join public.teams t on t.id = ts.team_id where t.name in ('Sénior', 'RBAC Teste')), 1, 'coordenador só vê a equipa atribuída');
select ok(not private.can_access_team_season('b8000000-0000-4000-8000-000000000008'::uuid), 'coordenador não acede a uma equipa sem atribuição');

reset role;
select set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"b2000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.club_members where id = 'b9000000-0000-4000-8000-000000000009'), 1, 'secretaria vê registos administrativos de sócios');
select ok(private.can_manage_club_finance((select id from public.clubs where slug = 'gd-gemeos')), 'secretaria pode gerir finanças');

reset role;
select set_config('request.jwt.claim.sub', 'b3000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"b3000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.membership_dues where id = 'ba000000-0000-4000-8000-00000000000a'), 1, 'conselho fiscal consulta quotas');
select is((select count(*)::integer from public.member_payments where id = 'bb000000-0000-4000-8000-00000000000b'), 1, 'conselho fiscal consulta pagamentos');
select is((select count(*)::integer from public.club_expenses where id = 'bc000000-0000-4000-8000-00000000000c'), 1, 'conselho fiscal consulta despesas');
select is((select count(*)::integer from public.club_members where id = 'b9000000-0000-4000-8000-000000000009'), 0, 'conselho fiscal não consulta dados pessoais de sócios');
select ok(not private.can_manage_club_finance((select id from public.clubs where slug = 'gd-gemeos')), 'conselho fiscal não altera registos financeiros');
select is(has_function_privilege('authenticated', 'public.update_staff_membership(uuid,uuid,uuid,text,text,boolean,uuid[])', 'EXECUTE'), false, 'contas de equipa não podem invocar o gestor interno de perfis');

reset role;
select set_config('request.jwt.claim.sub', 'b5000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"b5000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.membership_dues), 0, 'treinador não consulta finanças');

reset role;
select set_config('request.jwt.claim.sub', 'b6000000-0000-4000-8000-000000000006', true);
select set_config('request.jwt.claims', '{"sub":"b6000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::integer from public.team_seasons ts join public.teams t on t.id = ts.team_id where t.name in ('Sénior', 'RBAC Teste')), 0, 'conta de direção desativada não acede às equipas');
select ok(not private.is_club_admin((select id from public.clubs where slug = 'gd-gemeos')), 'conta de direção desativada perde privilégios de administração');

reset role;
select ok(not exists (
  select 1 from pg_constraint
  where conrelid = 'public.profiles'::regclass and conname = 'profiles_staff_roles_only'
    and pg_get_constraintdef(oid) like '%athlete%'
), 'o perfil de atleta não é permitido como conta');
select * from finish();
rollback;
