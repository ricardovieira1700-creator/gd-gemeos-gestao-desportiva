begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(8);
do $$ declare c uuid; begin
 insert into public.clubs(name,slug) values('Teste modelos','wa-template-test') returning id into c;
 insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
 ('f3900000-0000-4000-8000-000000000001','authenticated','authenticated','templates-admin@example.test','',now(),now()),
 ('f3900000-0000-4000-8000-000000000002','authenticated','authenticated','templates-coach@example.test','',now(),now());
 insert into public.profiles(id,club_id,full_name,role) values
 ('f3900000-0000-4000-8000-000000000001',c,'Direção','admin'),
 ('f3900000-0000-4000-8000-000000000002',c,'Treinador','coach');
 perform set_config('test.template_club',c::text,true);
end $$;
select ok((select relrowsecurity from pg_class where oid='public.wa_local_templates'::regclass),'RLS ativa');
select set_config('request.jwt.claim.sub','f3900000-0000-4000-8000-000000000002',true);
set local role authenticated;
select throws_ok(format('select public.wa_local_template_save(%L,null,%L,%L)',current_setting('test.template_club'),'Nome','Olá'),null,null,'treinador sem acesso');
reset role;
select set_config('request.jwt.claim.sub','f3900000-0000-4000-8000-000000000001',true);
set local role authenticated;
select throws_ok(format('select public.wa_local_template_save(%L,null,%L,%L)',current_setting('test.template_club'),'Nome','Olá {outro}'),null,null,'variável inválida');
select set_config('test.template_id',public.wa_local_template_save(current_setting('test.template_club')::uuid,null,'Aviso','Olá {nome}')::text,true);
select is((select count(*) from public.wa_local_templates where club_id=current_setting('test.template_club')::uuid),1::bigint,'modelo guardado');
select is(public.wa_local_template_save(current_setting('test.template_club')::uuid,current_setting('test.template_id')::uuid,'Novo nome','Olá {nome}'),current_setting('test.template_id')::uuid,'atualiza modelo');
select is((select name from public.wa_local_templates where id=current_setting('test.template_id')::uuid),'Novo nome'::text,'nome atualizado');
select is(public.wa_local_template_delete(current_setting('test.template_club')::uuid,current_setting('test.template_id')::uuid),true,'elimina modelo');
select is((select count(*) from public.wa_local_templates where club_id=current_setting('test.template_club')::uuid),0::bigint,'modelo removido');
reset role;
rollback;
