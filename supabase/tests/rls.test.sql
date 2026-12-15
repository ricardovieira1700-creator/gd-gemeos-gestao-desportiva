begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

do $$
declare
  club_uuid uuid;
  season_uuid uuid;
  senior_team_uuid uuid;
  other_team_uuid uuid;
  senior_team_season_uuid uuid;
  other_team_season_uuid uuid;
begin
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values
    ('77777777-7777-4777-8777-777777777777', 'authenticated', 'authenticated', 'coach-rls@example.test', '', now(), now(), now()),
    ('88888888-8888-4888-8888-888888888888', 'authenticated', 'authenticated', 'admin-rls@example.test', '', now(), now(), now()),
    ('99999999-9999-4999-8999-999999999999', 'authenticated', 'authenticated', 'health-rls@example.test', '', now(), now(), now()),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'wellbeing-rls@example.test', '', now(), now(), now())
  on conflict (id) do nothing;

  select id into club_uuid from public.clubs where slug = 'gd-gemeos';
  select id into season_uuid from public.seasons where club_id = club_uuid and name = '2026/2027';
  select id into senior_team_uuid from public.teams where club_id = club_uuid and name = 'Sénior';

  insert into public.teams (club_id, name, category)
  values (club_uuid, 'RLS Teste', 'Sénior')
  on conflict (club_id, name) do update set category = excluded.category
  returning id into other_team_uuid;

  select id into senior_team_season_uuid from public.team_seasons
  where team_id = senior_team_uuid and season_id = season_uuid;

  insert into public.team_seasons (team_id, season_id)
  values (other_team_uuid, season_uuid)
  on conflict (team_id, season_id) do update set team_id = excluded.team_id
  returning id into other_team_season_uuid;

  insert into public.profiles (id, club_id, full_name, role)
  values
    ('77777777-7777-4777-8777-777777777777', club_uuid, 'Treinador de teste', 'coach'),
    ('88888888-8888-4888-8888-888888888888', club_uuid, 'Direção de teste', 'admin'),
    ('99999999-9999-4999-8999-999999999999', club_uuid, 'Saúde de teste', 'health_staff'),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', club_uuid, 'Bem-estar de teste', 'wellbeing_staff')
  on conflict (id) do update set club_id = excluded.club_id, role = excluded.role;

  insert into public.team_assignments (profile_id, team_season_id)
  values ('77777777-7777-4777-8777-777777777777', senior_team_season_uuid)
  on conflict (profile_id, team_season_id) do nothing;

  insert into public.sensitive_access_assignments (club_id, profile_id, team_season_id, domain, created_by)
  values
    (club_uuid, '99999999-9999-4999-8999-999999999999', senior_team_season_uuid, 'health', '88888888-8888-4888-8888-888888888888'),
    (club_uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', senior_team_season_uuid, 'wellbeing', '88888888-8888-4888-8888-888888888888')
  on conflict (profile_id, team_season_id, domain) do nothing;

  insert into public.athletes (id, club_id, full_name)
  values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', club_uuid, 'Atleta RLS teste');

  insert into public.registrations (id, athlete_id, team_season_id, shirt_number)
  values (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    senior_team_season_uuid,
    98
  );

  insert into public.athletes (id, club_id, full_name)
  values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', club_uuid, 'Atleta de outra equipa RLS teste');

  insert into public.registrations (id, athlete_id, team_season_id, shirt_number)
  values (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    other_team_season_uuid,
    99
  );

  insert into public.training_sessions (team_season_id, title, starts_at)
  values
    (senior_team_season_uuid, 'Treino Sénior RLS', now() + interval '1 day'),
    (other_team_season_uuid, 'Treino Outra Equipa RLS', now() + interval '1 day');
end;
$$;

select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from public.team_seasons),
  1,
  'treinador só vê a equipa que lhe foi atribuída'
);

select is(
  (select count(*)::integer from public.training_sessions),
  1,
  'treinador só vê treinos da sua equipa'
);

select is(
  (select count(*)::integer from public.registrations),
  1,
  'treinador só vê atletas inscritos na sua equipa'
);

update public.training_sessions
set title = 'Atualizado pelo treinador'
where title in ('Treino Sénior RLS', 'Treino Outra Equipa RLS');

select is(
  (select count(*)::integer
   from public.training_sessions
   where title = 'Atualizado pelo treinador'),
  1,
  'treinador só altera treinos da sua equipa'
);

reset role;
select set_config('request.jwt.claim.sub', '99999999-9999-4999-8999-999999999999', true);
select set_config('request.jwt.claims', '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from public.team_seasons),
  1,
  'profissional de saúde só vê equipas que lhe foram atribuídas'
);

select public.set_athlete_availability(
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid,
  'restricted',
  'Sem contacto',
  current_date + 7
);

select is(
  (select count(*)::integer from public.athlete_availability where registration_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  1,
  'profissional de saúde atribuído pode definir a disponibilidade'
);

reset role;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select coach_restriction from public.athlete_availability where registration_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  'Sem contacto',
  'treinador atribuído só lê a instrução de disponibilidade partilhada'
);

update public.athlete_availability
set status = 'available', coach_restriction = null, valid_until = null
where registration_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

select is(
  (select status from public.athlete_availability where registration_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  'restricted',
  'treinador não altera o estado de disponibilidade'
);

select is(
  has_column_privilege('authenticated', 'public.registrations', 'injured', 'UPDATE'),
  false,
  'treinador não pode alterar a antiga marcação de lesão'
);

reset role;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from public.athlete_availability),
  0,
  'profissional de bem-estar não vê dados de disponibilidade de saúde'
);

reset role;
select set_config('request.jwt.claim.sub', '88888888-8888-4888-8888-888888888888', true);
select set_config('request.jwt.claims', '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from public.team_seasons),
  2,
  'direção consegue ver todas as equipas do clube'
);

select is(
  (select count(*)::integer from public.sensitive_access_assignments),
  2,
  'direção consegue consultar as atribuições de acesso'
);

select * from finish();
rollback;
