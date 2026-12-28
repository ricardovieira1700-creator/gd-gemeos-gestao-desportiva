-- Optional WhatsApp Web transport. The Meta transport remains unchanged.
-- Only an administrator can provision a worker credential. Store its digest only.
create table private.wa_local_worker_keys (
 club_id uuid primary key references public.clubs(id) on delete restrict,
 secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$')
);
revoke all on private.wa_local_worker_keys from public,anon,authenticated,service_role;
create function public.wa_local_worker_auth(p_club uuid,p_secret text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(auth.role()='service_role' and length(p_secret) between 32 and 256 and exists(
  select 1 from private.wa_local_worker_keys k where k.club_id=p_club
   and k.secret_hash=encode(sha256(convert_to(p_secret,'UTF8')),'hex')),false)
$$;
revoke all on function public.wa_local_worker_auth(uuid,text) from public,anon,authenticated;
grant execute on function public.wa_local_worker_auth(uuid,text) to service_role;
alter table public.club_members
 add column wa_web_consent_at timestamptz,
 add column wa_web_revoked_at timestamptz,
 add column wa_web_consent_source text,
 add column wa_web_consent_purpose text,
 add column wa_web_consent_phone text;
-- Direct client writes cannot manufacture consent. The audited definer RPC owns changes.
create function private.wa_local_guard_consent() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and
  ((tg_op='INSERT' and (new.wa_web_consent_at is not null or new.wa_web_revoked_at is not null
    or new.wa_web_consent_source is not null or new.wa_web_consent_purpose is not null or new.wa_web_consent_phone is not null))
   or (tg_op='UPDATE' and (new.wa_web_consent_at,new.wa_web_revoked_at,new.wa_web_consent_source,new.wa_web_consent_purpose,new.wa_web_consent_phone)
     is distinct from (old.wa_web_consent_at,old.wa_web_revoked_at,old.wa_web_consent_source,old.wa_web_consent_purpose,old.wa_web_consent_phone))) then
  raise exception 'Usa o registo de consentimento.' using errcode='42501';
 end if;
 return new;
end; $$;
create trigger wa_local_guard_consent before insert or update on public.club_members
 for each row execute function private.wa_local_guard_consent();
revoke all on function private.wa_local_guard_consent() from public,anon,authenticated;
create table public.wa_local_consent_events (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id),
 member_id uuid not null references public.club_members(id), actor uuid not null references public.profiles(id),
 opted_in boolean not null, source text not null, purpose text not null, created_at timestamptz not null default now()
);
alter table public.wa_local_consent_events enable row level security;
revoke all on public.wa_local_consent_events from public,anon,authenticated,service_role;
create function public.wa_local_record_consent(p_club uuid,p_member uuid,p_opted_in boolean,p_source text,p_purpose text)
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
create table public.wa_local_control (
 club_id uuid primary key references public.clubs(id) on delete restrict,
 desired boolean not null default false,
 generation bigint not null default 0,
 daily_limit integer not null default 50 check (daily_limit between 1 and 1000),
 connection_state text not null default 'disconnected' check (connection_state in ('disconnected','connecting','qr','ready','error')),
 qr_data text, qr_expires_at timestamptz, heartbeat_at timestamptz, worker_id uuid,
 next_send_at timestamptz not null default now(), stopped boolean not null default true,
 updated_at timestamptz not null default now()
);
create table public.wa_local_previews (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id),
 actor uuid not null references public.profiles(id), body text not null, audience text not null,
 test_phone text, recipients jsonb not null, expires_at timestamptz not null default now()+interval '15 minutes',
 used_at timestamptz, created_at timestamptz not null default now()
);
create table public.wa_local_jobs (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id),
 preview_id uuid not null references public.wa_local_previews(id), member_id uuid references public.club_members(id),
 phone text not null, message text not null, is_test boolean not null default false,
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','no_whatsapp','cancelled','unknown')),
 reason text, claim_id uuid, started_at timestamptz, finished_at timestamptz,
 created_at timestamptz not null default now(),
 unique(preview_id,member_id)
);
create index wa_local_jobs_queue on public.wa_local_jobs(club_id,status,created_at);
create index wa_local_jobs_daily on public.wa_local_jobs(club_id,started_at) where started_at is not null;
alter table public.wa_local_control enable row level security;
alter table public.wa_local_previews enable row level security;
alter table public.wa_local_jobs enable row level security;
revoke all on public.wa_local_control,public.wa_local_previews,public.wa_local_jobs from public,anon,authenticated,service_role;

create function private.wa_local_phone(p text) returns text language sql immutable set search_path='' as $$
 select case when d ~ '^9[1236][0-9]{7}$' then '351'||d
             when d ~ '^3519[1236][0-9]{7}$' then d else null end
 from (select regexp_replace(regexp_replace(coalesce(p,''),'[^0-9]','','g'),'^00','') d) s
$$;
create function private.wa_local_consent(p public.club_members) returns boolean language sql stable set search_path='' as $$
 select coalesce(p.wa_web_consent_at is not null and nullif(btrim(p.wa_web_consent_source),'') is not null
 and nullif(btrim(p.wa_web_consent_purpose),'') is not null
 and p.wa_web_consent_phone is not null and p.wa_web_consent_phone=private.wa_local_phone(p.phone)
 and (p.wa_web_revoked_at is null or p.wa_web_consent_at>p.wa_web_revoked_at)
 and (p.whatsapp_opt_out_at is null or p.wa_web_consent_at>p.whatsapp_opt_out_at),false)
$$;
revoke all on function private.wa_local_phone(text),private.wa_local_consent(public.club_members) from public,anon,authenticated;
create function public.wa_local_status(p_club uuid) returns jsonb language plpgsql security definer set search_path='' as $$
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
create function public.wa_local_control_action(p_club uuid,p_action text,p_limit integer default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 insert into public.wa_local_control(club_id) values(p_club) on conflict do nothing;
 if p_action='connect' then
  update public.wa_local_control set desired=true,generation=generation+1,qr_data=null,qr_expires_at=null,updated_at=now() where club_id=p_club and not desired;
 elsif p_action='disconnect' then
  update public.wa_local_control set desired=false,generation=generation+1,qr_data=null,qr_expires_at=null,stopped=true,updated_at=now() where club_id=p_club;
 elsif p_action='stop' then
  update public.wa_local_control set stopped=true,updated_at=now() where club_id=p_club;
 elsif p_action='limit' and p_limit between 1 and 1000 then
  update public.wa_local_control set daily_limit=p_limit,updated_at=now() where club_id=p_club;
 else raise exception 'Ação inválida.'; end if;
 if p_action in ('stop','disconnect') then
  update public.wa_local_jobs set status='cancelled',reason='Parado pela direção.',finished_at=now() where club_id=p_club and status='pending';
 end if;
end; $$;

create function public.wa_local_preview(p_club uuid,p_body text,p_audience text,p_ids uuid[] default '{}',p_test_phone text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare recipients jsonb; phone text; pid uuid;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_body is null or length(btrim(p_body)) not between 1 and 2000 or p_audience is null or p_audience not in ('all','arrears','selected','test') then raise exception 'Mensagem ou audiência inválida.'; end if;
 if position('{' in replace(p_body,'{nome}',''))>0 or position('}' in replace(p_body,'{nome}',''))>0 then raise exception 'Apenas a variável {nome} é permitida.'; end if;
 if p_audience='test' then
  phone:=private.wa_local_phone(p_test_phone);
  if phone is null then raise exception 'Número português inválido.'; end if;
  recipients:=jsonb_build_array(jsonb_build_object('member_id',null,'name','Teste','phone',phone,'message',replace(p_body,'{nome}','Teste')));
 else
  select coalesce(jsonb_agg(jsonb_build_object('member_id',m.id,'name',m.full_name,'phone',private.wa_local_phone(m.phone),
    'message',replace(p_body,'{nome}',m.full_name)) order by m.full_name,m.id),'[]'::jsonb) into recipients
  from public.club_members m where m.club_id=p_club and m.member_type::text='associate' and m.active
   and private.wa_local_consent(m) and private.wa_local_phone(m.phone) is not null
   and (p_audience='all' or (p_audience='selected' and m.id=any(p_ids))
    or (p_audience='arrears' and exists (
     select 1 from public.membership_dues d where d.club_id=p_club and d.member_id=m.id
      and d.due_date < (now() at time zone 'Europe/Lisbon')::date and d.amount >
      coalesce((select sum(mp.amount) from public.member_payments mp where mp.membership_due_id=d.id and mp.club_id=d.club_id),0))));
 end if;
 delete from public.wa_local_previews where club_id=p_club and used_at is null and expires_at<=now();
 insert into public.wa_local_previews(club_id,actor,body,audience,test_phone,recipients)
 values(p_club,auth.uid(),p_body,p_audience,phone,recipients) returning id into pid;
 return jsonb_build_object('id',pid,'recipients',recipients);
end; $$;
create function public.wa_local_confirm(p_preview uuid) returns integer language plpgsql security definer set search_path='' as $$
declare p public.wa_local_previews; n integer;
begin
 select * into p from public.wa_local_previews where id=p_preview for update;
 if p.id is null or not private.can_manage_club_finance(p.club_id) or p.actor<>auth.uid() or p.used_at is not null or p.expires_at<=now() then
  raise exception 'Pré-visualização inválida ou expirada.'; end if;
 if jsonb_array_length(p.recipients)=0 then raise exception 'Sem destinatários elegíveis.'; end if;
 insert into public.wa_local_control(club_id) values(p.club_id) on conflict do nothing;
 if not exists(select 1 from public.wa_local_control where club_id=p.club_id and desired and connection_state='ready'
   and heartbeat_at>now()-interval '30 seconds') then raise exception 'Liga primeiro o WhatsApp Web.'; end if;
 update public.wa_local_control set stopped=false,updated_at=now() where club_id=p.club_id;
 insert into public.wa_local_jobs(club_id,preview_id,member_id,phone,message,is_test)
 select p.club_id,p.id,(r->>'member_id')::uuid,r->>'phone',r->>'message',p.audience='test'
 from jsonb_array_elements(p.recipients) r;
 get diagnostics n=row_count;
 update public.wa_local_previews set used_at=now() where id=p.id;
 return n;
end; $$;

-- The worker owns a short lease. An interrupted send is never automatically retried.
create function public.wa_local_worker(p_club uuid,p_worker uuid,p_action text,p_data jsonb default '{}')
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
revoke all on function public.wa_local_status(uuid),public.wa_local_control_action(uuid,text,integer),
 public.wa_local_preview(uuid,text,text,uuid[],text),public.wa_local_confirm(uuid),public.wa_local_worker(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.wa_local_status(uuid),public.wa_local_control_action(uuid,text,integer),
 public.wa_local_preview(uuid,text,text,uuid[],text),public.wa_local_confirm(uuid) to authenticated;
grant execute on function public.wa_local_worker(uuid,uuid,text,jsonb) to service_role;
