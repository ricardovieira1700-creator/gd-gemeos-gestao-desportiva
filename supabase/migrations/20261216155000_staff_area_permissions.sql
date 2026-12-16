create table public.staff_area_permissions (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  areas text[] not null,
  updated_at timestamptz not null default now(),
  check (areas <@ array['roster','training','matches','evolution']::text[])
);
insert into public.staff_area_permissions(profile_id, areas)
select id, array['roster','training','matches','evolution']::text[]
from public.profiles where role::text in ('coach','coordinator');
alter table public.staff_area_permissions enable row level security;
revoke all on public.staff_area_permissions from anon, authenticated;
grant select, insert, update, delete on public.staff_area_permissions to authenticated;
create policy staff_area_permissions_read on public.staff_area_permissions
for select to authenticated using (
  profile_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = profile_id
      and private.is_club_admin(p.club_id)
  )
);
create policy staff_area_permissions_manage on public.staff_area_permissions
for all to authenticated using (
  exists (select 1 from public.profiles p where p.id = profile_id and private.is_club_admin(p.club_id))
) with check (
  exists (select 1 from public.profiles p where p.id = profile_id
    and p.role::text in ('coach','coordinator') and private.is_club_admin(p.club_id))
);

create function private.staff_area_allowed(p_area text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    left join public.staff_area_permissions a on a.profile_id = p.id
    where p.id = (select auth.uid()) and p.is_active
      and (p.role::text not in ('coach','coordinator') or p_area = any(a.areas))
  );
$$;
revoke all on function private.staff_area_allowed(text) from public, anon;
grant execute on function private.staff_area_allowed(text) to authenticated, service_role;

create function public.set_staff_area_permissions(p_club_id uuid, p_profile_id uuid, p_areas text[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_club_admin(p_club_id) then
    raise exception 'Sem permissão para gerir acessos.';
  end if;
  if p_areas is null or not (p_areas <@ array['roster','training','matches','evolution']::text[]) then
    raise exception 'Áreas inválidas.';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id
    and club_id = p_club_id and role::text in ('coach','coordinator')) then
    raise exception 'Seleciona uma conta de treinador ou coordenador deste clube.';
  end if;
  insert into public.staff_area_permissions(profile_id, areas) values (p_profile_id, p_areas)
  on conflict (profile_id) do update set areas = excluded.areas, updated_at = now();
end;
$$;
revoke all on function public.set_staff_area_permissions(uuid,uuid,text[]) from public, anon;
grant execute on function public.set_staff_area_permissions(uuid,uuid,text[]) to authenticated;

-- Existing team policies continue to enforce club and team scope.
-- Restrictive policies add the area check to those policies.
do $$
declare item record;
begin
  for item in select * from (values
    ('training_sessions','private.staff_area_allowed(''training'')'),
    ('training_exercises','private.staff_area_allowed(''training'')'),
    ('training_macrocycles','private.staff_area_allowed(''training'')'),
    ('training_periods','private.staff_area_allowed(''training'')'),
    ('training_microcycles','private.staff_area_allowed(''training'')'),
    ('attendance','private.staff_area_allowed(''training'')'),
    ('matches','private.staff_area_allowed(''matches'')'),
    ('competitions','private.staff_area_allowed(''matches'')'),
    ('match_squad','private.staff_area_allowed(''matches'')'),
    ('match_events','private.staff_area_allowed(''matches'')'),
    ('match_notes','private.staff_area_allowed(''matches'')'),
    ('athlete_match_reviews','private.staff_area_allowed(''matches'')'),
    ('season_objectives','private.staff_area_allowed(''evolution'')'),
    ('planning_cycles','private.staff_area_allowed(''evolution'')'),
    ('game_models','private.staff_area_allowed(''evolution'')')
  ) as rules(table_name, expression)
  loop
    execute pg_catalog.format('create policy staff_area_guard on public.%I as restrictive for all to authenticated using (%s) with check (%s)',
      item.table_name, item.expression, item.expression);
  end loop;
end;
$$;
create policy staff_event_area_guard on public.event_availability as restrictive for all to authenticated
using ((training_session_id is not null and private.staff_area_allowed('training'))
  or (match_id is not null and private.staff_area_allowed('matches')))
with check ((training_session_id is not null and private.staff_area_allowed('training'))
  or (match_id is not null and private.staff_area_allowed('matches')));
create policy staff_roster_guard on public.registrations as restrictive for all to authenticated
using (private.staff_area_allowed('roster') or private.staff_area_allowed('training')
  or private.staff_area_allowed('matches') or private.staff_area_allowed('evolution'))
with check (private.staff_area_allowed('roster'));
create policy staff_roster_insert_guard on public.registrations as restrictive for insert to authenticated
with check (private.staff_area_allowed('roster'));
create policy staff_roster_update_guard on public.registrations as restrictive for update to authenticated
using (private.staff_area_allowed('roster')) with check (private.staff_area_allowed('roster'));
create policy staff_roster_delete_guard on public.registrations as restrictive for delete to authenticated
using (private.staff_area_allowed('roster'));
create policy staff_athlete_docs_guard on public.athlete_documents as restrictive for all to authenticated
using (private.staff_area_allowed('roster')) with check (private.staff_area_allowed('roster'));
create policy staff_development_guard on public.athlete_development_records as restrictive for all to authenticated
using (private.staff_area_allowed('roster')) with check (private.staff_area_allowed('roster'));
create policy staff_athlete_update_guard on public.athletes as restrictive for update to authenticated
using (private.staff_area_allowed('roster')) with check (private.staff_area_allowed('roster'));
create policy staff_athlete_insert_guard on public.athletes as restrictive for insert to authenticated
with check (private.staff_area_allowed('roster'));
create policy staff_athlete_read_guard on public.athletes as restrictive for select to authenticated
using (private.staff_area_allowed('roster') or private.staff_area_allowed('training')
  or private.staff_area_allowed('matches') or private.staff_area_allowed('evolution'));
create policy staff_training_library_guard on public.training_exercise_library as restrictive for all to authenticated
using (private.staff_area_allowed('training')) with check (private.staff_area_allowed('training'));
create policy staff_training_venue_guard on public.training_venues as restrictive for all to authenticated
using (private.staff_area_allowed('training')) with check (private.staff_area_allowed('training'));
create policy staff_storage_area_guard on storage.objects as restrictive for all to authenticated
using (
  case bucket_id
    when 'athlete-documents' then private.staff_area_allowed('roster')
    when 'training-diagrams' then private.staff_area_allowed('training')
    else true end
) with check (
  case bucket_id
    when 'athlete-documents' then private.staff_area_allowed('roster')
    when 'training-diagrams' then private.staff_area_allowed('training')
    else true end
);
