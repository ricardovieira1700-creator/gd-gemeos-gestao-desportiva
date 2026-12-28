-- Shared plans contain only planning fields. Attendance, feedback and execution
-- records are deliberately excluded from the snapshot.
create table public.training_session_templates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 200),
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  exercises jsonb not null check (jsonb_typeof(exercises) = 'array' and jsonb_array_length(exercises) between 1 and 30),
  created_at timestamptz not null default now()
);
create index training_session_templates_club_idx on public.training_session_templates(club_id, created_at desc);
alter table public.training_session_templates enable row level security;
revoke all on public.training_session_templates from public, anon, authenticated;
grant select, delete on public.training_session_templates to authenticated;
grant all on public.training_session_templates to service_role;
create policy training_templates_read on public.training_session_templates for select to authenticated
using (private.staff_area_allowed('training') and private.can_access_training_library(club_id));
create policy training_templates_delete on public.training_session_templates for delete to authenticated
using (private.staff_area_allowed('training') and private.can_access_training_library(club_id)
  and (created_by = (select auth.uid()) or private.is_club_admin(club_id)));

-- The caller first copies any team-only diagrams to the club library folder.
-- Only verified objects in that folder may be referenced by a shared plan.
create function public.share_training_session_template(p_session uuid, p_diagrams jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.training_sessions%rowtype;
  e public.training_exercises%rowtype;
  v_club uuid;
  v_path text;
  v_exercises jsonb := '[]'::jsonb;
  v_id uuid;
begin
  if auth.uid() is null or not coalesce(private.staff_area_allowed('training'), false)
    or not coalesce(private.can_access_training_session(p_session), false) then
    raise exception 'Sem acesso a este treino.' using errcode = '42501';
  end if;
  select * into strict s from public.training_sessions where id = p_session;
  select t.club_id into strict v_club from public.team_seasons ts
    join public.teams t on t.id = ts.team_id where ts.id = s.team_season_id;
  if p_diagrams is null or jsonb_typeof(p_diagrams) <> 'object' then
    raise exception 'Mapeamento de diagramas inválido.';
  end if;
  for e in select * from public.training_exercises where training_session_id = p_session order by exercise_order loop
    v_path := null;
    if e.diagram_path is not null and e.diagram_path <> '' then
      v_path := coalesce(nullif(p_diagrams->>e.id::text, ''), e.diagram_path);
      if not starts_with(v_path, 'library/' || v_club::text || '/')
        or not exists (select 1 from storage.objects o where o.bucket_id = 'training-diagrams' and o.name = v_path) then
        raise exception 'O diagrama tem de estar guardado na biblioteca do clube.';
      end if;
    end if;
    v_exercises := v_exercises || jsonb_build_array(jsonb_build_object(
      'title', e.title, 'duration_minutes', e.duration_minutes, 'description', e.description,
      'spatial_organization', e.spatial_organization, 'variants', e.variants, 'diagram_path', v_path,
      'phase', e.phase, 'category', e.category, 'objective', e.objective,
      'success_criteria', e.success_criteria, 'repetitions', e.repetitions,
      'athlete_count', e.athlete_count, 'board_data', e.board_data
    ));
  end loop;
  if jsonb_array_length(v_exercises) = 0 then raise exception 'A ficha precisa de exercícios.'; end if;
  insert into public.training_session_templates(club_id, created_by, title, plan, exercises)
  values (v_club, auth.uid(), left(s.title,200), jsonb_build_object(
    'duration_total_minutes', s.duration_total_minutes, 'materials', s.materials,
    'technical_tactical_objective', s.technical_tactical_objective,
    'physical_objective', s.physical_objective, 'psychosocial_objective', s.psychosocial_objective,
    'initial_duration_minutes', s.initial_duration_minutes, 'initial_description', s.initial_description,
    'initial_space', s.initial_space, 'initial_rules', s.initial_rules,
    'final_duration_minutes', s.final_duration_minutes, 'final_description', s.final_description
  ), v_exercises) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.share_training_session_template(uuid,jsonb) from public, anon;
grant execute on function public.share_training_session_template(uuid,jsonb) to authenticated, service_role;
