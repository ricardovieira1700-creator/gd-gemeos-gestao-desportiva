-- Restore the original WhatsApp Web functions before removing the expanded audience helper.
begin;
drop function public.wa_local_set_athlete_phone(uuid,uuid,text);
drop function public.wa_local_preview_filtered(uuid,text,text,uuid[],text,text);
create or replace function public.wa_local_record_consent(p_club uuid,p_member uuid,p_opted_in boolean,p_source text,p_purpose text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_opted_in is null or nullif(btrim(p_source),'') is null or length(p_source)>250
  or nullif(btrim(p_purpose),'') is null or length(p_purpose)>250 then raise exception 'Indica a origem e a finalidade do consentimento.'; end if;
 perform 1 from public.club_members where id=p_member and club_id=p_club and member_type='associate' for update;
 if not found then raise exception 'Sócio inválido.'; end if;
 if p_opted_in then
  if private.wa_local_phone((select phone from public.club_members where id=p_member)) is null then
   raise exception 'Regista primeiro um número móvel português válido.';
  end if;
  update public.club_members set wa_web_consent_at=clock_timestamp(),wa_web_consent_source=btrim(p_source),
   wa_web_consent_purpose=btrim(p_purpose),
   wa_web_consent_phone=private.wa_local_phone((select phone from public.club_members where id=p_member)) where id=p_member;
 else
  update public.club_members set wa_web_revoked_at=clock_timestamp() where id=p_member;
 end if;
 insert into public.wa_local_consent_events(club_id,member_id,actor,opted_in,source,purpose)
 values(p_club,p_member,auth.uid(),p_opted_in,btrim(p_source),btrim(p_purpose));
 return true;
end; $$;
revoke all on function public.wa_local_record_consent(uuid,uuid,boolean,text,text) from public,anon;
grant execute on function public.wa_local_record_consent(uuid,uuid,boolean,text,text) to authenticated;
create or replace function public.wa_local_status(p_club uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.wa_local_control; result jsonb;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 select * into c from public.wa_local_control where club_id=p_club;
 select coalesce(jsonb_agg(to_jsonb(j) - 'claim_id' - 'message' - 'phone' order by j.created_at desc),'[]'::jsonb)
 into result from (select id,member_id,is_test,status,reason,created_at,finished_at from public.wa_local_jobs
 where club_id=p_club order by created_at desc limit 200) j;
 return jsonb_build_object('desired',coalesce(c.desired,false),'state',
 case when c.heartbeat_at is null or c.heartbeat_at<now()-interval '30 seconds' then 'offline' else c.connection_state end,
 'qr',case when c.qr_expires_at>now() and c.heartbeat_at>now()-interval '30 seconds' and c.desired then c.qr_data else null end,
 'daily_limit',coalesce(c.daily_limit,50),'stopped',coalesce(c.stopped,true),'jobs',result,
 'consents',(select coalesce(jsonb_object_agg(m.id,private.wa_local_consent(m)),'{}'::jsonb)
 from public.club_members m where m.club_id=p_club and m.member_type='associate'));
end; $$;
create or replace function public.wa_local_worker(p_club uuid,p_worker uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.wa_local_control; j public.wa_local_jobs; m public.club_members; claim uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Sem acesso.' using errcode='42501'; end if;
 insert into public.wa_local_control(club_id) values(p_club) on conflict do nothing;
 select * into c from public.wa_local_control where club_id=p_club for update;
 if p_worker is null or (p_action<>'heartbeat' and
   (c.worker_id is distinct from p_worker or c.heartbeat_at is null or c.heartbeat_at<=now()-interval '30 seconds')) then
  return jsonb_build_object('owned',false,'allowed',false);
 end if;
 if c.worker_id is not null and c.worker_id<>p_worker and c.heartbeat_at>now()-interval '30 seconds' then
  return jsonb_build_object('owned',false); end if;
 if c.worker_id is distinct from p_worker then
  update public.wa_local_jobs set status='unknown',reason='Envio interrompido. Verificar no WhatsApp antes de novo envio.',finished_at=now()
  where club_id=p_club and status='sending';
 end if;
 update public.wa_local_control set worker_id=p_worker,heartbeat_at=now() where club_id=p_club;
 -- A lost completion must not leave the queue stuck or trigger a resend.
 update public.wa_local_jobs set status='unknown',reason='Envio interrompido. Verificar no WhatsApp antes de novo envio.',finished_at=now()
 where club_id=p_club and status='sending' and started_at<now()-interval '5 minutes';
 if p_action='heartbeat' then
  return jsonb_build_object('owned',true,'desired',c.desired,'generation',c.generation,'stopped',c.stopped);
 elsif p_action='state' then
  if p_data->>'state' is null or p_data->>'state' not in ('disconnected','connecting','qr','ready','error') then raise exception 'Estado inválido.'; end if;
  update public.wa_local_control set connection_state=p_data->>'state',
   qr_data=case when p_data->>'state'='qr' and length(p_data->>'qr')<100000 then p_data->>'qr' else null end,
   qr_expires_at=case when p_data->>'state'='qr' then now()+interval '40 seconds' else null end
   where club_id=p_club and generation=(p_data->>'generation')::bigint and desired=(p_data->>'desired')::boolean;
  return '{}'::jsonb;
 elsif p_action='claim' then
  if not c.desired or c.stopped or c.connection_state<>'ready' or c.next_send_at>now()
   or exists(select 1 from public.wa_local_jobs where club_id=p_club and status='sending') then return '{}'::jsonb; end if;
  if (select count(*) from public.wa_local_jobs where club_id=p_club and started_at is not null
    and (started_at at time zone 'Europe/Lisbon')::date=(now() at time zone 'Europe/Lisbon')::date)>=c.daily_limit then return '{}'::jsonb; end if;
  select * into j from public.wa_local_jobs where club_id=p_club and status='pending' order by created_at,id limit 1 for update;
  if j.id is null then return '{}'::jsonb; end if;
  if not j.is_test then
   select * into m from public.club_members where id=j.member_id and club_id=p_club;
   if m.id is null or not m.active or m.member_type::text<>'associate' or not private.wa_local_consent(m)
    or private.wa_local_phone(m.phone) is distinct from j.phone then
    update public.wa_local_jobs set status='cancelled',reason='Consentimento ou número alterado.',finished_at=now() where id=j.id;
    return '{}'::jsonb;
   end if;
  end if;
  claim:=gen_random_uuid();
  update public.wa_local_jobs set status='sending',claim_id=claim,started_at=now() where id=j.id;
  update public.wa_local_control set next_send_at=now()+make_interval(secs=>15+floor(random()*16)::int) where club_id=p_club;
  return jsonb_build_object('id',j.id,'claim',claim,'phone',j.phone,'message',j.message);
 elsif p_action='authorize' then
  select * into j from public.wa_local_jobs where id=(p_data->>'id')::uuid and club_id=p_club and claim_id=(p_data->>'claim')::uuid and status='sending' for update;
  if j.id is null or not c.desired or c.stopped or c.connection_state<>'ready' then return '{"allowed":false}'::jsonb; end if;
  if not j.is_test then
   select * into m from public.club_members where id=j.member_id and club_id=p_club;
   if m.id is null or not m.active or m.member_type::text<>'associate' or not private.wa_local_consent(m)
    or private.wa_local_phone(m.phone) is distinct from j.phone then return '{"allowed":false}'::jsonb; end if;
  end if;
  return '{"allowed":true}'::jsonb;
 elsif p_action='finish' then
  if p_data->>'status' is null or p_data->>'status' not in ('sent','failed','no_whatsapp','cancelled','unknown') then raise exception 'Estado inválido.'; end if;
  update public.wa_local_jobs set status=p_data->>'status',reason=left(p_data->>'reason',300),finished_at=now()
   where id=(p_data->>'id')::uuid and club_id=p_club and claim_id=(p_data->>'claim')::uuid and status='sending';
  if found then
   update public.wa_local_control set next_send_at=now()+make_interval(secs=>15+floor(random()*16)::int) where club_id=p_club;
  end if;
  return '{}'::jsonb;
 end if;
 raise exception 'Ação inválida.';
end; $$;
drop function private.wa_local_recipient(public.club_members,text);
commit;
