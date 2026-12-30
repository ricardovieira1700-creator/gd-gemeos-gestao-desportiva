-- Private import ledger and authenticated FPF worker. Existing manual records are never replaced.
create table private.fpf_match_imports (
  source_id uuid not null references public.club_competition_sources(id) on delete cascade,
  external_match_id text not null check (external_match_id ~ '^[0-9]+$'),
  match_id uuid references public.matches(id) on delete set null,
  payload jsonb not null,
  imported_payload jsonb,
  state text not null default 'review' check (state in ('imported','review')),
  reason text,
  checked_at timestamptz not null default now(),
  primary key (source_id,external_match_id)
);
alter table private.fpf_match_imports enable row level security;
revoke all on private.fpf_match_imports from public,anon,authenticated;
create table private.fpf_match_worker_state (
  singleton boolean primary key default true check(singleton),
  secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  requested_at timestamptz,
  last_finished_at timestamptz,
  last_error text
);
alter table private.fpf_match_worker_state enable row level security;
revoke all on private.fpf_match_worker_state from public,anon,authenticated;
insert into private.fpf_match_worker_state(singleton) values(true);

create function private.fpf_normalize_club(value text) returns text
language sql immutable set search_path='' as $$
 select btrim(regexp_replace(lower(translate(coalesce(value,''),
 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')), '[^a-z0-9]+',' ','g'))
$$;
revoke all on function private.fpf_normalize_club(text) from public,anon,authenticated;

-- The edge worker uses its server-side service key to check this secret.
create function public.fpf_worker_authorize(p_secret text) returns boolean
language sql security definer set search_path='' as $$
 select coalesce((select length(p_secret)=72 and secret=p_secret from private.fpf_match_worker_state where singleton),false)
$$;
revoke all on function public.fpf_worker_authorize(text) from public,anon,authenticated;
grant execute on function public.fpf_worker_authorize(text) to service_role;

create function private.request_fpf_match_sync(force_request boolean default false) returns bigint
language plpgsql security definer set search_path='' as $$
declare st record; req bigint;
begin
 select * into st from private.fpf_match_worker_state where singleton for update;
 if not force_request and st.requested_at is not null and st.requested_at>now()-interval '4 days' then return null; end if;
 if st.requested_at>now()-interval '10 minutes' then return null; end if;
 req:=net.http_post(
   url:='https://xpeazqselpfuklkzbobc.supabase.co/functions/v1/fpf-match-sync',
   headers:=jsonb_build_object('Content-Type','application/json','x-fpf-worker-secret',st.secret),
   body:='{}'::jsonb,timeout_milliseconds:=150000);
 update private.fpf_match_worker_state set requested_at=now(),last_error=null where singleton;
 return req;
end $$;
revoke all on function private.request_fpf_match_sync(boolean) from public,anon,authenticated;

create function public.fpf_worker_finish(p_error text default null) returns void
language sql security definer set search_path='' as $$
 update private.fpf_match_worker_state set last_finished_at=now(),last_error=left(p_error,300) where singleton
$$;
revoke all on function public.fpf_worker_finish(text) from public,anon,authenticated;
grant execute on function public.fpf_worker_finish(text) to service_role;

create function public.fpf_import_match(p_external_id text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare src record; old record; candidate record; item jsonb; e jsonb; reg uuid; rel uuid;
  match_uuid uuid; k timestamptz; ishome boolean; opponent_name text; h int; a int;
  candidates int; exact_count int; reason_text text; mapped jsonb:='{}'::jsonb; typ text;
begin
 if p_external_id !~ '^[0-9]{1,12}$' or jsonb_typeof(p_payload)<>'object'
   or octet_length(p_payload::text)>100000 then raise exception 'Dados inválidos'; end if;
 select cs.id,cs.team_season_id into strict src from public.club_competition_sources cs
 where cs.provider='FPF' and cs.official_competition_id='30441'
 and cs.source_url='https://resultados.fpf.pt/Competition/Details?competitionId=30441&seasonId=106'
 and cs.competition_name='Campeonato Distrital 1.ª Divisão · Série E';
 perform pg_advisory_xact_lock(hashtextextended(src.id::text||':'||p_external_id,0));
 select * into old from private.fpf_match_imports where source_id=src.id and external_match_id=p_external_id for update;
 insert into private.fpf_match_imports(source_id,external_match_id,payload)
 values(src.id,p_external_id,p_payload)
 on conflict(source_id,external_match_id) do update set payload=excluded.payload,checked_at=now();
 if old.imported_payload is not null then
   if old.imported_payload=p_payload then
     update private.fpf_match_imports set state='imported',reason=null where source_id=src.id and external_match_id=p_external_id;
     return jsonb_build_object('state','unchanged');
   end if;
   update private.fpf_match_imports set state='review',reason='A ficha oficial mudou após a importação; preservar alterações locais'
   where source_id=src.id and external_match_id=p_external_id;
   return jsonb_build_object('state','review');
 end if;
 begin
   k:=(p_payload->>'kickoff')::timestamp at time zone 'Europe/Lisbon';
   ishome:=(p_payload->>'home')::boolean;
   opponent_name:=p_payload->>'opponent';
   h:=(p_payload->>'homeScore')::int; a:=(p_payload->>'awayScore')::int;
   if k is null or k>now()-interval '2 hours' or k<now()-interval '2 years'
      or ishome is null or length(opponent_name) not between 2 and 160
      or h not between 0 and 30 or a not between 0 and 30
      or jsonb_typeof(p_payload->'squad')<>'array' or jsonb_typeof(p_payload->'events')<>'array'
      or jsonb_array_length(p_payload->'squad') not between 11 and 30
      or jsonb_array_length(p_payload->'events')>150 then raise exception 'Ficha incompleta ou ainda não terminada'; end if;
   if jsonb_array_length(coalesce(p_payload->'warnings','[]'::jsonb))>0 then
     raise exception 'Ficha com eventos por esclarecer';
   end if;
   -- Official abbreviated name for the same opponent.
   select count(*),count(*) filter (where (m.kickoff_at at time zone 'Europe/Lisbon')::date=(k at time zone 'Europe/Lisbon')::date)
   into candidates,exact_count from public.matches m
   where m.team_season_id=src.team_season_id and m.is_home=ishome
     and (private.fpf_normalize_club(m.opponent)=private.fpf_normalize_club(opponent_name)
       or (private.fpf_normalize_club(opponent_name)='agrupamento din cr' and private.fpf_normalize_club(m.opponent)='adcr santa cristina'))
     and abs((m.kickoff_at at time zone 'Europe/Lisbon')::date-(k at time zone 'Europe/Lisbon')::date)<=2;
   if exact_count>1 or (exact_count=0 and candidates>1) then raise exception 'Mais de um jogo local possível'; end if;
   if candidates>0 then
     select m.* into candidate from public.matches m where m.team_season_id=src.team_season_id and m.is_home=ishome
       and (private.fpf_normalize_club(m.opponent)=private.fpf_normalize_club(opponent_name)
       or (private.fpf_normalize_club(opponent_name)='agrupamento din cr' and private.fpf_normalize_club(m.opponent)='adcr santa cristina'))
       and abs((m.kickoff_at at time zone 'Europe/Lisbon')::date-(k at time zone 'Europe/Lisbon')::date)<=2
       and (exact_count=0 or (m.kickoff_at at time zone 'Europe/Lisbon')::date=(k at time zone 'Europe/Lisbon')::date)
       for update;
     match_uuid:=candidate.id;
     if exists(select 1 from public.match_squad where match_id=match_uuid)
       or exists(select 1 from public.match_events where match_id=match_uuid)
       or exists(select 1 from public.match_notes where match_id=match_uuid)
       or candidate.status='live' or candidate.home_score<>0 or candidate.away_score<>0 then
       raise exception 'Jogo local contém dados; preservado para revisão';
     end if;

   else
     -- Do not create a duplicate if an unrelated local fixture occupies the date.
     if exists(select 1 from public.matches m where m.team_season_id=src.team_season_id
       and (m.kickoff_at at time zone 'Europe/Lisbon')::date=(k at time zone 'Europe/Lisbon')::date) then
       raise exception 'Existe outro jogo local nesta data';
     end if;
   end if;
   if (select count(*) from jsonb_array_elements(p_payload->'squad') x where x->>'role'='starter')<>11
      or (select count(distinct x->>'fpfId') from jsonb_array_elements(p_payload->'squad') x)<>jsonb_array_length(p_payload->'squad')
      then raise exception 'Onze ou identidades inválidos'; end if;
   for item in select value from jsonb_array_elements(p_payload->'squad') loop
     if item->>'role' not in ('starter','substitute') or coalesce(item->>'fpfId','') !~ '^[0-9]+$' then raise exception 'Convocado inválido'; end if;
     select r.id into strict reg from private.fpf_player_identity_links l
       join public.registrations r on r.id=l.registration_id
       where l.source='fpf' and l.external_player_id=item->>'fpfId' and r.team_season_id=src.team_season_id;
     mapped:=mapped||jsonb_build_object(item->>'fpfId',reg);
   end loop;
   if (select count(distinct value) from jsonb_each_text(mapped))<>jsonb_array_length(p_payload->'squad') then
     raise exception 'Dois nomes da FPF apontam para o mesmo atleta';
   end if;
   if (select count(*) from jsonb_array_elements(p_payload->'events') x where x->>'type'='goal')<>(case when ishome then h else a end)
      or (select count(*) from jsonb_array_elements(p_payload->'events') x where x->>'type' in ('own_goal','opponent_goal'))<>(case when ishome then a else h end)
      then raise exception 'Golos não coincidem com o resultado'; end if;
   if match_uuid is null then
     insert into public.matches(team_season_id,opponent,is_home,kickoff_at,kickoff_time_confirmed,status)
     values(src.team_season_id,opponent_name,ishome,k,true,'finished') returning id into match_uuid;
   else
     update public.matches set kickoff_at=case when kickoff_time_confirmed then kickoff_at else k end,
       kickoff_time_confirmed=true,status='finished' where id=match_uuid;
   end if;
   for item in select value from jsonb_array_elements(p_payload->'squad') loop
     insert into public.match_squad(match_id,registration_id,squad_role)
     values(match_uuid,(mapped->> (item->>'fpfId'))::uuid,(item->>'role')::public.squad_role);
   end loop;
   for e in select value from jsonb_array_elements(p_payload->'events') loop
     typ:=e->>'type';
     if typ not in ('goal','own_goal','opponent_goal','yellow_card','red_card','substitution')
       or coalesce(e->>'minute','') !~ '^[0-9]{1,3}$' or (e->>'minute')::int>130 then raise exception 'Evento inválido'; end if;
     reg:=(mapped->> (e->>'player'))::uuid; rel:=(mapped->> (e->>'related'))::uuid;
     if (typ in ('own_goal','yellow_card','red_card','substitution') and reg is null)
        or (typ='substitution' and (rel is null or rel=reg)) then raise exception 'Atleta do evento por identificar'; end if;
     insert into public.match_events(match_id,elapsed_seconds,event_type,athlete_registration_id,related_registration_id)
     values(match_uuid,(e->>'minute')::int*60,typ::public.match_event_type,reg,rel);
   end loop;
   if not exists(select 1 from public.matches where id=match_uuid and home_score=h and away_score=a) then
     raise exception 'Resultado recalculado divergente';
   end if;
   update private.fpf_match_imports set match_id=match_uuid,imported_payload=p_payload,state='imported',reason=null
   where source_id=src.id and external_match_id=p_external_id;
   return jsonb_build_object('state','imported');
 exception when others then
   reason_text:=case when sqlstate='P0002' then 'Correspondência de atleta em falta'
     when sqlstate='P0003' then 'Correspondência de atleta duplicada' else left(sqlerrm,250) end;
   update private.fpf_match_imports set state='review',reason=reason_text
   where source_id=src.id and external_match_id=p_external_id;
   return jsonb_build_object('state','review','reason',reason_text);
 end;
end $$;
revoke all on function public.fpf_import_match(text,jsonb) from public,anon,authenticated;
grant execute on function public.fpf_import_match(text,jsonb) to service_role;
select cron.schedule('gd-gemeos-fpf-matches','*/5 * * * *','select private.request_fpf_match_sync(false)');
