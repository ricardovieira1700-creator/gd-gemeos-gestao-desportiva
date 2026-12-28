-- Expand WhatsApp Web audiences. Existing consent stays bound to the recorded phone.
create function private.wa_local_recipient(p public.club_members, audience text) returns boolean
language plpgsql stable set search_path='' as $$
declare today date := (now() at time zone 'Europe/Lisbon')::date; has_due boolean; outstanding boolean; overdue boolean;
begin
 if p.id is null or audience is null then return false; end if;
 if audience='youth_arrears' then
  return (p.member_type='athlete' or p.athlete_id is not null) and p.active and exists(
   select 1 from public.membership_dues d where d.club_id=p.club_id and d.member_id=p.id
    and d.description ~ '^Mensalidade · [0-9]{4}-[0-9]{2}$' and d.due_date<today and d.amount>
    coalesce((select sum(mp.amount) from public.member_payments mp where mp.club_id=d.club_id and mp.membership_due_id=d.id),0));
 end if;
 if audience='selected' then return p.member_type in ('associate','athlete') or p.athlete_id is not null; end if;
 if p.member_type<>'associate' then return false; end if;
 if audience='all' then return true; end if;
 if audience='active' then return p.active; end if;
 if audience='inactive' then return not p.active; end if;
 if audience='birthdays' then return coalesce(extract(month from p.date_of_birth)=extract(month from today)
  and extract(day from p.date_of_birth)=extract(day from today),false); end if;
 select count(*)>0,coalesce(bool_or(d.amount>coalesce(pay.amount,0)),false),
  coalesce(bool_or(d.due_date<today and d.amount>coalesce(pay.amount,0)),false)
 into has_due,outstanding,overdue
 from public.membership_dues d left join lateral (
  select sum(mp.amount) amount from public.member_payments mp where mp.club_id=d.club_id and mp.membership_due_id=d.id
 ) pay on true where d.club_id=p.club_id and d.member_id=p.id;
 if audience='arrears' then return overdue; end if;
 if audience='regularized' then return has_due and not outstanding; end if;
 return false;
end; $$;
revoke all on function private.wa_local_recipient(public.club_members,text) from public,anon,authenticated;
create function public.wa_local_set_athlete_phone(p_club uuid,p_member uuid,p_phone text) returns boolean
language plpgsql security definer set search_path='' as $$
declare m public.club_members; normalized text;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 normalized:=private.wa_local_phone(p_phone);
 if normalized is null then raise exception 'Indica um número móvel português válido.'; end if;
 select * into m from public.club_members where id=p_member and club_id=p_club
  and (member_type='athlete' or athlete_id is not null) for update;
 if not found then raise exception 'Atleta inválido.'; end if;
 if private.wa_local_phone(m.phone) is not distinct from normalized then return true; end if;
 update public.club_members set phone='+'||normalized,
  wa_web_revoked_at=case when wa_web_consent_at is not null then clock_timestamp() else wa_web_revoked_at end,
  whatsapp_opt_out_at=case when whatsapp_opt_in_at is not null then clock_timestamp() else whatsapp_opt_out_at end,
  whatsapp_opt_out_source=case when whatsapp_opt_in_at is not null then 'Contacto alterado' else whatsapp_opt_out_source end
 where id=p_member and club_id=p_club;
 return true;
end; $$;
revoke all on function public.wa_local_set_athlete_phone(uuid,uuid,text) from public,anon;
grant execute on function public.wa_local_set_athlete_phone(uuid,uuid,text) to authenticated;
create or replace function public.wa_local_record_consent(p_club uuid,p_member uuid,p_opted_in boolean,p_source text,p_purpose text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_opted_in is null or nullif(btrim(p_source),'') is null or length(p_source)>250
  or nullif(btrim(p_purpose),'') is null or length(p_purpose)>250 then raise exception 'Indica a origem e a finalidade do consentimento.'; end if;
 perform 1 from public.club_members where id=p_member and club_id=p_club and (member_type='associate' or member_type='athlete' or athlete_id is not null) for update;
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
 from public.club_members m where m.club_id=p_club and (m.member_type in ('associate','athlete') or m.athlete_id is not null)));
end; $$;
create function public.wa_local_preview_filtered(p_club uuid,p_body text,p_audience text,p_ids uuid[] default '{}',
 p_test_phone text default null,p_search text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare recipients jsonb; phone text; pid uuid;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_body is null or length(btrim(p_body)) not between 1 and 2000 or p_audience is null
  or p_audience not in ('all','active','inactive','arrears','regularized','birthdays','selected','youth_arrears','test')
  or length(coalesce(p_search,''))>100 then raise exception 'Mensagem ou audiência inválida.'; end if;
 if position('{' in replace(p_body,'{nome}',''))>0 or position('}' in replace(p_body,'{nome}',''))>0 then raise exception 'Apenas a variável {nome} é permitida.'; end if;
 if p_audience='test' then
  phone:=private.wa_local_phone(p_test_phone);
  if phone is null then raise exception 'Número português inválido.'; end if;
  recipients:=jsonb_build_array(jsonb_build_object('member_id',null,'name','Teste','phone',phone,'message',replace(p_body,'{nome}','Teste')));
 else
  select coalesce(jsonb_agg(jsonb_build_object('member_id',m.id,'name',m.full_name,'phone',private.wa_local_phone(m.phone),
   'message',replace(p_body,'{nome}',m.full_name)) order by m.full_name,m.id),'[]'::jsonb) into recipients
  from public.club_members m where m.club_id=p_club and private.wa_local_recipient(m,p_audience)
   and private.wa_local_consent(m) and private.wa_local_phone(m.phone) is not null
   and (p_audience<>'selected' or m.id=any(coalesce(p_ids,'{}')))
   and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(m.full_name||' '||coalesce(m.member_number::text,'')))>0);
 end if;
 delete from public.wa_local_previews where club_id=p_club and used_at is null and expires_at<=now();
 insert into public.wa_local_previews(club_id,actor,body,audience,test_phone,recipients)
 values(p_club,auth.uid(),p_body,p_audience,phone,recipients) returning id into pid;
 return jsonb_build_object('id',pid,'recipients',recipients);
end; $$;
revoke all on function public.wa_local_preview_filtered(uuid,text,text,uuid[],text,text) from public,anon;
grant execute on function public.wa_local_preview_filtered(uuid,text,text,uuid[],text,text) to authenticated;
create or replace function public.wa_local_worker(p_club uuid,p_worker uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.wa_local_control; j public.wa_local_jobs; m public.club_members; claim uuid; audience text;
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
   select p.audience into audience from public.wa_local_previews p where p.id=j.preview_id;
   if m.id is null or not private.wa_local_recipient(m,audience) or not private.wa_local_consent(m)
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
   select p.audience into audience from public.wa_local_previews p where p.id=j.preview_id;
   if m.id is null or not private.wa_local_recipient(m,audience) or not private.wa_local_consent(m)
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
