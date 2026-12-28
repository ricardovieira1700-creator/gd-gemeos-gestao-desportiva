begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
do $$ declare c uuid; other_club uuid; begin
 insert into public.clubs(name,slug) values('Teste estado','production-check-test') returning id into c;
 insert into public.clubs(name,slug) values('Outro clube','production-check-other') returning id into other_club;
 insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('fa800000-0000-4000-8000-000000000001','authenticated','authenticated','production-admin@example.test','',now(),now()),
 ('fa800000-0000-4000-8000-000000000002','authenticated','authenticated','production-coach@example.test','',now(),now());
 insert into public.profiles(id,club_id,full_name,role) values
 ('fa800000-0000-4000-8000-000000000001',c,'Direção','admin'),
 ('fa800000-0000-4000-8000-000000000002',c,'Treinador','coach');
 perform set_config('test.production_club',c::text,true);
 perform set_config('test.production_other',other_club::text,true);
end $$;
select set_config('request.jwt.claim.sub','fa800000-0000-4000-8000-000000000002',true);
set local role authenticated;
select throws_ok(format('select public.club_production_check(%L)',current_setting('test.production_club')),'42501',null,'treinador sem acesso');
select throws_ok('select * from public.club_backup_runs','42501',null,'sem acesso direto ao registo de cópias');
reset role;
select set_config('request.jwt.claim.sub','fa800000-0000-4000-8000-000000000001',true);
set local role authenticated;
select lives_ok(format('select public.club_production_check(%L)',current_setting('test.production_club')),'direção consulta o seu clube');
select throws_ok(format('select public.club_production_check(%L)',current_setting('test.production_other')),'42501',null,'direção sem acesso a outro clube');
select throws_ok('select public.backup_project_identity()','42501',null,'identidade de cópia reservada ao serviço');
select throws_ok(format('select public.record_club_backup(%L,%L,now(),1,%L)',current_setting('test.production_club'),'verified',repeat('a',64)),'42501',null,'utilizador não pode declarar cópia verificada');
reset role;
rollback;
