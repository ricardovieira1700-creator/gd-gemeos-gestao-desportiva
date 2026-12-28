begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(10);
do $$ declare c uuid; a uuid; begin
 insert into public.clubs(name,slug) values('Teste aniversários','birthday-inbox-test') returning id into c;
 insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('f5800000-0000-4000-8000-000000000001','authenticated','authenticated','birth-admin@example.test','',now(),now()),
 ('f5800000-0000-4000-8000-000000000002','authenticated','authenticated','birth-coach@example.test','',now(),now());
 insert into public.profiles(id,club_id,full_name,role) values
 ('f5800000-0000-4000-8000-000000000001',c,'Direção','admin'),('f5800000-0000-4000-8000-000000000002',c,'Treinador','coach');
 perform set_config('request.jwt.claim.sub','f5800000-0000-4000-8000-000000000001',true);
 insert into public.athletes(club_id,full_name,date_of_birth) values(c,'Atleta Hoje',(now() at time zone 'Europe/Lisbon')::date - interval '20 years') returning id into a;
 insert into public.club_members(club_id,full_name,member_type,athlete_id,date_of_birth)
 values(c,'Atleta Hoje','associate',a,(now() at time zone 'Europe/Lisbon')::date - interval '20 years');
 insert into public.club_members(club_id,full_name,member_type,date_of_birth)
 values(c,'Sócio Hoje','associate',(now() at time zone 'Europe/Lisbon')::date - interval '30 years'),
 (c,'Sem data','associate',null);
 perform set_config('test.birth_club',c::text,true);
end $$;
select set_config('request.jwt.claim.sub','f5800000-0000-4000-8000-000000000002',true);
set local role authenticated;
select throws_ok(format('select public.read_club_birthdays(%L)',current_setting('test.birth_club')),null,null,'treinador sem acesso');
select throws_ok(format('select public.wa_local_preset_save(%L,%L,%L,%L)',current_setting('test.birth_club'),'birthday','Aniversário','Olá'),null,null,'treinador sem edição');
reset role;
select set_config('request.jwt.claim.sub','f5800000-0000-4000-8000-000000000001',true);
set local role authenticated;
select is(jsonb_array_length(public.read_club_birthdays(current_setting('test.birth_club')::uuid)),2,'atleta e sócio sem duplicação');
select is((select count(*) from jsonb_array_elements(public.read_club_birthdays(current_setting('test.birth_club')::uuid)) x where (x->>'read')::boolean),0::bigint,'avisos novos');
select is(public.ack_club_birthdays(current_setting('test.birth_club')::uuid,array(select x->>'key' from jsonb_array_elements(public.read_club_birthdays(current_setting('test.birth_club')::uuid)) x)),true,'marcar como lidos');
select is((select count(*) from jsonb_array_elements(public.read_club_birthdays(current_setting('test.birth_club')::uuid)) x where (x->>'read')::boolean),2::bigint,'avisos lidos');
select set_config('test.birth_preset',public.wa_local_preset_save(current_setting('test.birth_club')::uuid,'birthday','Aniversário','Olá {nome}')::text,true);
select is(public.wa_local_preset_save(current_setting('test.birth_club')::uuid,'birthday','Parabéns','Parabéns {nome}')::text,current_setting('test.birth_preset'),'editar mantém o modelo');
select is((select body from public.wa_local_templates where id=current_setting('test.birth_preset')::uuid),'Parabéns {nome}'::text,'texto atualizado');
select throws_ok(format('select public.wa_local_preset_save(%L,%L,%L,%L)',current_setting('test.birth_club'),'birthday','Nome','Olá {outro}'),null,null,'variável inválida');
select throws_ok(format('select public.wa_local_preset_save(%L,%L,%L,%L)',current_setting('test.birth_club'),'unknown','Nome','Olá'),null,null,'modelo desconhecido');
reset role;
rollback;
