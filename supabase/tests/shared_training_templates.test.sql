begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);
do $$
declare c uuid; c2 uuid; season_id uuid; team1 uuid; team2 uuid; ts1 uuid; ts2 uuid; s1 uuid; s2 uuid;
begin
  insert into public.clubs(name,slug) values ('Teste modelos','training-template-test') returning id into c;
  insert into public.clubs(name,slug) values ('Outro clube','training-template-other') returning id into c2;
  insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
  ('f8a00000-0000-4000-8000-000000000001','authenticated','authenticated','template-coach@example.test','',now(),now()),
  ('f8a00000-0000-4000-8000-000000000002','authenticated','authenticated','template-other@example.test','',now(),now()),
  ('f8a00000-0000-4000-8000-000000000003','authenticated','authenticated','template-admin@example.test','',now(),now());
  insert into public.profiles(id,club_id,full_name,role) values
  ('f8a00000-0000-4000-8000-000000000001',c,'Treinador','coach'),
  ('f8a00000-0000-4000-8000-000000000002',c2,'Outro treinador','coach'),
  ('f8a00000-0000-4000-8000-000000000003',c,'Direção','admin');
  insert into public.staff_area_permissions(profile_id,areas) values
  ('f8a00000-0000-4000-8000-000000000001',array['training']),
  ('f8a00000-0000-4000-8000-000000000002',array['training']);
  insert into public.seasons(club_id,name,starts_on,ends_on) values(c,'Teste modelos','2026-07-01','2027-06-30') returning id into season_id;
  insert into public.teams(club_id,name) values(c,'Equipa 1') returning id into team1;
  insert into public.teams(club_id,name) values(c,'Equipa 2') returning id into team2;
  insert into public.team_seasons(team_id,season_id) values(team1,season_id) returning id into ts1;
  insert into public.team_seasons(team_id,season_id) values(team2,season_id) returning id into ts2;
  insert into public.team_assignments(profile_id,team_season_id) values('f8a00000-0000-4000-8000-000000000001',ts1);
  insert into public.training_sessions(team_season_id,title,starts_at,athlete_feedback,post_training_notes,execution_notes)
  values(ts1,'Sessão partilhada',now(),'Feedback privado','Nota privada','Execução privada') returning id into s1;
  insert into public.training_sessions(team_season_id,title,starts_at) values(ts2,'Sessão sem acesso',now()) returning id into s2;
  insert into public.training_exercises(training_session_id,exercise_order,title,duration_minutes,description,actual_notes)
  values(s1,1,'Rondo',10,'Descrição','Nota privada');
  perform set_config('test.template_session',s1::text,true);
  perform set_config('test.template_other',s2::text,true);
  perform set_config('test.template_club',c::text,true);
end $$;
select set_config('request.jwt.claim.sub','f8a00000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"f8a00000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select lives_ok(format('select public.share_training_session_template(%L)',current_setting('test.template_session')),'treinador partilha sessão atribuída');
select throws_ok(format('select public.share_training_session_template(%L)',current_setting('test.template_other')),'42501',null,'sem acesso à sessão de outra equipa');
select is((select count(*) from public.training_session_templates)::integer,1,'modelo visível no clube');
select ok((select not (plan ? 'athlete_feedback' or plan ? 'post_training_notes' or plan ? 'execution_notes') from public.training_session_templates limit 1),'não copia feedback ou execução');
select ok((select not ((exercises->0) ? 'actual_notes' or (exercises->0) ? 'actual_duration_minutes') from public.training_session_templates limit 1),'não copia notas de execução dos exercícios');
select throws_ok('insert into public.training_session_templates default values','42501',null,'não permite inserir modelos diretamente');
reset role;
select set_config('request.jwt.claim.sub','f8a00000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f8a00000-0000-4000-8000-000000000002","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.training_session_templates)::integer,0,'outro clube não lê modelos');
select throws_ok(format('select public.share_training_session_template(%L)',current_setting('test.template_session')),'42501',null,'outro clube não partilha sessão');
reset role;
select set_config('request.jwt.claim.sub','f8a00000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"f8a00000-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role authenticated;
select is((select count(*) from public.training_session_templates)::integer,1,'direção lê modelos do clube');
select lives_ok('delete from public.training_session_templates','direção remove modelo');
reset role;
rollback;
