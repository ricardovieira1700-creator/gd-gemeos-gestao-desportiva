begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(14);
do $$
declare c uuid; m uuid;
begin
 insert into public.clubs(name,slug) values('Teste WhatsApp','wa-local-test') returning id into c;
 insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('f2900000-0000-4000-8000-000000000001','authenticated','authenticated','wa-admin@example.test','',now(),now()),
 ('f2900000-0000-4000-8000-000000000002','authenticated','authenticated','wa-coach@example.test','',now(),now());
 insert into public.profiles(id,club_id,full_name,role) values
 ('f2900000-0000-4000-8000-000000000001',c,'Direção','admin'),
 ('f2900000-0000-4000-8000-000000000002',c,'Treinador','coach');
 insert into public.club_members(club_id,full_name,phone,member_type) values(c,'Ana Teste','+351 912 345 678','associate') returning id into m;
 perform set_config('test.wa_club',c::text,true),set_config('test.wa_member',m::text,true);
end $$;
select ok((select relrowsecurity from pg_class where oid='public.wa_local_jobs'::regclass),'fila com RLS');
select is(private.wa_local_phone('00351 912 345 678'),'351912345678','normalização');
select is(private.wa_local_phone('+44 123456789'),null::text,'rejeita estrangeiro');
select set_config('request.jwt.claim.sub','f2900000-0000-4000-8000-000000000002',true);
set local role authenticated;
select throws_ok(format('select public.wa_local_status(%L)',current_setting('test.wa_club')),null,null,'treinador sem acesso');
select throws_ok(format('select public.wa_local_record_consent(%L,%L,true,%L,%L)',current_setting('test.wa_club'),current_setting('test.wa_member'),'formulário','mensagens'),null,null,'treinador sem consentimento');
select throws_ok(format('select public.wa_local_worker(%L,gen_random_uuid(),%L)',current_setting('test.wa_club'),'heartbeat'),null,null,'utilizador não controla serviço');
reset role;
select set_config('request.jwt.claim.sub','f2900000-0000-4000-8000-000000000001',true);
set local role authenticated;
select is(jsonb_array_length(public.wa_local_preview(current_setting('test.wa_club')::uuid,'Olá {nome}','all')->'recipients'),0,'sem consentimento por defeito');
select is(public.wa_local_record_consent(current_setting('test.wa_club')::uuid,current_setting('test.wa_member')::uuid,true,'formulário','mensagens'),true,'regista consentimento');
select is(jsonb_array_length(public.wa_local_preview(current_setting('test.wa_club')::uuid,'Olá {nome}','all')->'recipients'),1,'inclui autorizado');
select set_config('test.wa_preview',(public.wa_local_preview(current_setting('test.wa_club')::uuid,'Olá {nome}','all')->>'id'),true);
select public.wa_local_control_action(current_setting('test.wa_club')::uuid,'connect');
reset role;
select set_config('request.jwt.claim.role','service_role',true);
select public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','heartbeat');
select public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','state',jsonb_build_object('state','ready','generation',1,'desired',true));
set local role authenticated;
select is(public.wa_local_confirm(current_setting('test.wa_preview')::uuid),1,'coloca um envio em fila');
select throws_ok(format('select public.wa_local_confirm(%L)',current_setting('test.wa_preview')),null,null,'não duplica confirmação');
reset role;
do $$ declare j jsonb; begin
 j:=public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','claim');
 perform set_config('test.wa_claim',j::text,true);
end $$;
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
select public.wa_local_record_consent(current_setting('test.wa_club')::uuid,current_setting('test.wa_member')::uuid,false,'pedido do sócio','mensagens');
reset role;
select set_config('request.jwt.claim.role','service_role',true);
select is((public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','authorize',current_setting('test.wa_claim')::jsonb)->>'allowed')::boolean,false,'revogação bloqueia envio em curso');
select public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','finish',current_setting('test.wa_claim')::jsonb||'{"status":"unknown"}'::jsonb);
select is(public.wa_local_worker(current_setting('test.wa_club')::uuid,'f2900000-0000-4000-8000-000000000003','claim'),'{}'::jsonb,'envio incerto nunca volta à fila');
select is((select status from public.wa_local_jobs where club_id=current_setting('test.wa_club')::uuid limit 1),'unknown'::text,'guarda estado incerto');
rollback;
