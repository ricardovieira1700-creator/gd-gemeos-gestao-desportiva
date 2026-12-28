-- Compare the database and Storage API project identities before declaring a backup valid.
create table public.club_backup_project_identity (
 singleton boolean primary key default true check(singleton), identity uuid not null default gen_random_uuid()
);
insert into public.club_backup_project_identity(singleton) values(true);
alter table public.club_backup_project_identity enable row level security;
revoke all on public.club_backup_project_identity from public,anon,authenticated;
grant select on public.club_backup_project_identity to service_role;
create function public.backup_project_identity() returns uuid language sql stable security definer set search_path='' as $$
 select identity from public.club_backup_project_identity where singleton;
$$;
revoke all on function public.backup_project_identity() from public,anon,authenticated;
grant execute on function public.backup_project_identity() to service_role;
-- Status contains metadata only. Backups and keys stay outside the application.
create table public.club_backup_runs (
 id uuid primary key default gen_random_uuid(),
 club_id uuid not null references public.clubs(id) on delete cascade,
 state text not null check(state in ('verified','failed')),
 completed_at timestamptz not null,
 database_bytes bigint check(database_bytes>0),
 database_sha256 text check(database_sha256 ~ '^[a-f0-9]{64}$'),
 check ((state='verified' and database_bytes is not null and database_sha256 is not null)
     or (state='failed' and database_bytes is null and database_sha256 is null))
);
create index club_backup_runs_latest on public.club_backup_runs(club_id,completed_at desc);
alter table public.club_backup_runs enable row level security;
revoke all on public.club_backup_runs from public,anon,authenticated;
grant all on public.club_backup_runs to service_role;
create function public.record_club_backup(p_club uuid,p_state text,p_completed timestamptz,p_bytes bigint,p_sha256 text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_completed is null or p_completed>now()+interval '5 minutes' then raise exception 'Data inválida.'; end if;
 insert into public.club_backup_runs(club_id,state,completed_at,database_bytes,database_sha256)
 values(p_club,p_state,p_completed,p_bytes,p_sha256);
end; $$;
revoke all on function public.record_club_backup(uuid,text,timestamptz,bigint,text) from public,anon,authenticated;
grant execute on function public.record_club_backup(uuid,text,timestamptz,bigint,text) to service_role;

create function public.club_production_check(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_club_admin(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 return jsonb_build_object(
 'last_run',(select to_jsonb(b)-'database_sha256' from public.club_backup_runs b where b.club_id=p_club order by completed_at desc,id desc limit 1),
 'last_verified',(select to_jsonb(b)-'database_sha256' from public.club_backup_runs b where b.club_id=p_club and b.state='verified' order by completed_at desc,id desc limit 1),
 'buckets',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'private',coalesce(not b.public,false),'exists',b.id is not null) order by x.id)
   from (values ('athlete-documents'),('club-documents'),('training-diagrams')) x(id) left join storage.buckets b on b.id=x.id),'[]'::jsonb),
 'rls',coalesce((select count(*)=6 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname in ('athletes','registrations','profiles','matches','club_members','training_sessions')),false)
 );
end; $$;
revoke all on function public.club_production_check(uuid) from public,anon,authenticated;
grant execute on function public.club_production_check(uuid) to authenticated;
