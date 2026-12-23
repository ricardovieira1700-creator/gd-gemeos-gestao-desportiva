alter table private.training_rsvp_members add column absence_reason text
  check (absence_reason is null or pg_catalog.length(absence_reason) between 1 and 500);

-- Only group responses are accepted for new submissions.
revoke execute on function public.respond_training_rsvp_group(text,text,text) from anon, authenticated;
revoke execute on function public.respond_training_rsvp(text,text,text) from anon, authenticated;

create function public.submit_training_group_rsvp(p_token text, p_name text, p_status text, p_reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_registration uuid; v_matches integer; v_reason text; v_attendance public.attendance_status;
begin
  v_reason := nullif(pg_catalog.btrim(p_reason), '');
  if p_token is null or pg_catalog.length(p_token) <> 64
    or p_name is null or pg_catalog.length(p_name) not between 3 and 160
    or p_status is null or p_status not in ('confirmed','absent','maybe')
    or (p_status = 'absent' and (v_reason is null or pg_catalog.length(v_reason) > 500))
  then return false; end if;
  select s.id into v_session from private.training_rsvp_links l
  join public.training_sessions s on s.id = l.training_session_id
  where l.token = p_token and now() < coalesce(s.ends_at, s.starts_at + interval '2 hours');
  if v_session is null then return false; end if;
  select count(*), (pg_catalog.array_agg(r.id))[1] into v_matches, v_registration
  from private.training_rsvp_members m
  join public.registrations r on r.id = m.registration_id
  join public.athletes a on a.id = r.athlete_id
  join public.training_sessions s on s.id = m.training_session_id
  where m.training_session_id = v_session and r.active and r.team_season_id = s.team_season_id
    and pg_catalog.lower(pg_catalog.btrim(a.full_name)) = pg_catalog.lower(pg_catalog.btrim(p_name));
  if v_matches <> 1 then return false; end if;
  update private.training_rsvp_members set status = p_status, responded_at = now(),
    self_reported = true, absence_reason = case when p_status = 'absent' then v_reason else null end
  where training_session_id = v_session and registration_id = v_registration;
  v_attendance := case when p_status = 'confirmed' then 'present'::public.attendance_status
    when p_status = 'absent' then 'justified_absence'::public.attendance_status
    else 'pending'::public.attendance_status end;
  insert into public.attendance as a (training_session_id, registration_id, status, note, marked_by, updated_at)
  values (v_session, v_registration, v_attendance,
    case when p_status = 'absent' then 'Motivo comunicado: ' || v_reason else null end, null, now())
  on conflict (training_session_id, registration_id) do update
    set status = excluded.status, note = excluded.note, updated_at = now()
    where a.marked_by is null;
  return true;
end;
$$;
revoke all on function public.submit_training_group_rsvp(text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_training_group_rsvp(text,text,text,text) to anon, authenticated;

-- Include the reason in the staff-only response list.
create or replace function public.training_rsvp_admin(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not coalesce(private.can_manage_training_rsvp(p_session), false) then
    raise exception 'Sem acesso a este treino.' using errcode = '42501';
  end if;
  select pg_catalog.jsonb_build_object('token', l.token, 'members', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'registration_id', r.id, 'name', a.full_name, 'number', r.shirt_number,
      'status', m.status, 'responded_at', m.responded_at, 'absence_reason', m.absence_reason
    ) order by a.full_name)
    from private.training_rsvp_members m
    join public.registrations r on r.id = m.registration_id
    join public.athletes a on a.id = r.athlete_id
    where m.training_session_id = p_session and r.active and r.team_season_id = s.team_season_id
  ), '[]'::jsonb)) into v_result
  from private.training_rsvp_links l join public.training_sessions s on s.id = l.training_session_id
  where l.training_session_id = p_session;
  return v_result;
end;
$$;

-- Bring existing upcoming confirmations into the attendance view.
insert into public.attendance (training_session_id, registration_id, status, marked_by, updated_at)
select m.training_session_id, m.registration_id, 'present'::public.attendance_status, null, coalesce(m.responded_at, now())
from private.training_rsvp_members m
join public.training_sessions s on s.id = m.training_session_id
join public.registrations r on r.id = m.registration_id and r.team_season_id = s.team_season_id
where m.status = 'confirmed' and r.active and s.starts_at >= now()
on conflict (training_session_id, registration_id) do nothing;
