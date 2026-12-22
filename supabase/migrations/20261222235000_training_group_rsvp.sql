-- Private, revocable links for pre-training responses. No athlete accounts required.
create table private.training_rsvp_links (
  training_session_id uuid primary key references public.training_sessions(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
create table private.training_rsvp_members (
  training_session_id uuid not null references private.training_rsvp_links(training_session_id) on delete cascade,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  code text not null unique,
  status text check (status in ('confirmed','absent','maybe')),
  responded_at timestamptz,
  self_reported boolean not null default false,
  primary key (training_session_id, registration_id)
);
alter table private.training_rsvp_links enable row level security;
alter table private.training_rsvp_members enable row level security;
revoke all on private.training_rsvp_links, private.training_rsvp_members from public, anon, authenticated;

create function private.can_manage_training_rsvp(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.staff_area_allowed('training') and private.can_access_training_session(p_session);
$$;
revoke all on function private.can_manage_training_rsvp(uuid) from public, anon, authenticated;

create function public.prepare_training_rsvp(p_session uuid, p_rotate boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_team uuid;
begin
  if not coalesce(private.can_manage_training_rsvp(p_session), false) then
    raise exception 'Sem acesso a este treino.' using errcode = '42501';
  end if;
  select s.team_season_id into strict v_team from public.training_sessions s where s.id = p_session;
  insert into private.training_rsvp_links(training_session_id, token)
  values (p_session, pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', ''))
  on conflict (training_session_id) do nothing;
  if p_rotate then
    update private.training_rsvp_links set token = pg_catalog.replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '')
    where training_session_id = p_session;
  end if;
  insert into private.training_rsvp_members(training_session_id, registration_id, code)
  select p_session, r.id, pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '')
  from public.registrations r where r.team_season_id = v_team and r.active
  on conflict (training_session_id, registration_id) do nothing;
end;
$$;

create function public.training_rsvp_admin(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not coalesce(private.can_manage_training_rsvp(p_session), false) then
    raise exception 'Sem acesso a este treino.' using errcode = '42501';
  end if;
  select pg_catalog.jsonb_build_object('token', l.token, 'members', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'registration_id', r.id, 'name', a.full_name, 'number', r.shirt_number,
      'code', m.code, 'status', m.status, 'responded_at', m.responded_at, 'self_reported', m.self_reported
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

create function public.training_rsvp_public(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('title', s.title, 'starts_at', s.starts_at,
    'venue', s.venue, 'team', t.name,
    'open', now() < coalesce(s.ends_at, s.starts_at + interval '2 hours'))
  from private.training_rsvp_links l
  join public.training_sessions s on s.id = l.training_session_id
  join public.team_seasons ts on ts.id = s.team_season_id
  join public.teams t on t.id = ts.team_id
  where l.token = p_token and pg_catalog.length(p_token) = 64;
$$;

create function public.respond_training_rsvp(p_token text, p_code text, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_status is null or p_status not in ('confirmed','absent','maybe')
    or p_token is null or pg_catalog.length(p_token) <> 64
    or p_code is null or pg_catalog.length(p_code) <> 32 then return false; end if;
  update private.training_rsvp_members m set status = p_status, responded_at = now(), self_reported = false
  from private.training_rsvp_links l, public.training_sessions s, public.registrations r
  where l.token = p_token and s.id = l.training_session_id
    and m.training_session_id = s.id and m.code = p_code
    and r.id = m.registration_id and r.team_season_id = s.team_season_id and r.active
    and now() < coalesce(s.ends_at, s.starts_at + interval '2 hours');
  return found;
end;
$$;
revoke all on function public.prepare_training_rsvp(uuid,boolean), public.training_rsvp_admin(uuid),
  public.training_rsvp_public(text), public.respond_training_rsvp(text,text,text) from public, anon, authenticated;
grant execute on function public.prepare_training_rsvp(uuid,boolean), public.training_rsvp_admin(uuid) to authenticated;
grant execute on function public.training_rsvp_public(text), public.respond_training_rsvp(text,text,text) to anon, authenticated;

-- Group-link replies are self-reported. A personal link can subsequently amend them.
create function public.respond_training_rsvp_group(p_token text, p_name text, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_registration uuid; v_session uuid; v_matches integer;
begin
  if p_token is null or pg_catalog.length(p_token) <> 64
    or p_name is null or pg_catalog.length(p_name) not between 3 and 160
    or p_status is null or p_status not in ('confirmed','absent','maybe') then return false; end if;
  select s.id into v_session from private.training_rsvp_links l
  join public.training_sessions s on s.id = l.training_session_id
  where l.token = p_token and now() < coalesce(s.ends_at, s.starts_at + interval '2 hours');
  if v_session is null then return false; end if;
  select count(*) into v_matches from private.training_rsvp_members m
  join public.registrations r on r.id = m.registration_id
  join public.athletes a on a.id = r.athlete_id
  where m.training_session_id = v_session and r.active
    and pg_catalog.lower(pg_catalog.btrim(a.full_name)) = pg_catalog.lower(pg_catalog.btrim(p_name));
  if v_matches <> 1 then return false; end if;
  select r.id into v_registration from private.training_rsvp_members m
  join public.registrations r on r.id = m.registration_id
  join public.athletes a on a.id = r.athlete_id
  where m.training_session_id = v_session and r.active
    and pg_catalog.lower(pg_catalog.btrim(a.full_name)) = pg_catalog.lower(pg_catalog.btrim(p_name));
  update private.training_rsvp_members set status = p_status, responded_at = now(), self_reported = true
  where training_session_id = v_session and registration_id = v_registration and (status is null or self_reported);
  return found;
end;
$$;
revoke all on function public.respond_training_rsvp_group(text,text,text) from public, anon, authenticated;
grant execute on function public.respond_training_rsvp_group(text,text,text) to anon, authenticated;
