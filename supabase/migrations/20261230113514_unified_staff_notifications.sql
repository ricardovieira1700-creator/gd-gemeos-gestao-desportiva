-- Read receipts belong to the signed-in staff member. Source records remain in their modules.
create table private.staff_notice_reads (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  notice_key text not null,
  read_at timestamptz not null default now(),
  primary key (profile_id, notice_key)
);
alter table private.staff_notice_reads enable row level security;
revoke all on private.staff_notice_reads from public, anon, authenticated;

create function private.staff_notice_items(p_club uuid)
returns table(notice_key text, category text, title text, detail text, occurred_at timestamptz,
              destination text, team_id uuid, source_id uuid)
language sql stable security definer set search_path = '' as $$
  with actor as (
    select p.id, p.role::text as role from public.profiles p
    where p.id = (select auth.uid()) and p.club_id = p_club and p.is_active
      and p.role::text in ('admin','secretary','fiscal','coach','coordinator')
  ), day as (select (now() at time zone 'Europe/Lisbon')::date as today),
  scoped_teams as (
    select ts.id, t.name from public.team_seasons ts join public.teams t on t.id=ts.team_id
    where t.club_id=p_club and exists(select 1 from actor where role in ('admin','coach','coordinator'))
      and private.can_access_team_season(ts.id)
  )
  select 'birthday:'||b.birthday_key, 'Aniversários', b.person_name, b.person_type||' · Faz anos hoje',
    (d.today::timestamp at time zone 'Europe/Lisbon'), 'club', null::uuid, null::uuid
  from day d cross join lateral private.club_birthdays_today(p_club) b
  where private.can_manage_club_finance(p_club)
  union all
  select 'due:'||m.id::text||':'||m.due_date::text, 'Quotas', 'Quota em atraso',
    cm.full_name||' · '||m.description, (m.due_date::timestamp at time zone 'Europe/Lisbon'),
    'club',null::uuid,m.id
  from public.membership_dues m join public.club_members cm on cm.id=m.member_id and cm.club_id=m.club_id
  cross join day d
  where m.club_id=p_club and private.can_read_club_finance(p_club) and m.due_date<d.today
    and m.amount>coalesce((select sum(mp.amount) from public.member_payments mp where mp.membership_due_id=m.id and mp.club_id=p_club),0)
  union all
  select 'registration:'||r.id::text||':'||x.expiry::text||':'||x.kind, 'Inscrições',
    x.kind||' · '||a.full_name, t.name||' · '||to_char(x.expiry,'DD/MM/YYYY'),
    (x.expiry::timestamp at time zone 'Europe/Lisbon'), 'roster', t.id, r.id
  from public.registrations r join scoped_teams t on t.id=r.team_season_id
  join public.athletes a on a.id=r.athlete_id and a.club_id=p_club
  cross join lateral (values (r.registration_expires_on,'Inscrição'),(r.medical_exam_expires_on,'Exame médico')) x(expiry,kind)
  cross join day d
  where r.active and private.staff_area_allowed('roster') and x.expiry is not null and x.expiry<=d.today+30
  union all
  select 'document:'||c.id::text||':'||c.expires_on::text, 'Documentos', c.title,
    'Prazo · '||to_char(c.expires_on,'DD/MM/YYYY'), (c.expires_on::timestamp at time zone 'Europe/Lisbon'),
    'deadlines',null::uuid,c.id
  from public.club_documents c cross join day d
  where c.club_id=p_club and private.is_club_admin(p_club) and c.expires_on is not null and c.expires_on<=d.today+30
  union all
  select 'cert:'||c.id::text||':'||c.due_on::text, 'Certificação', c.title,
    'Prazo · '||to_char(c.due_on,'DD/MM/YYYY'), (c.due_on::timestamp at time zone 'Europe/Lisbon'),
    'deadlines',null::uuid,c.id
  from public.club_certification_criteria c cross join day d
  where c.club_id=p_club and private.is_club_admin(p_club) and c.due_on is not null
    and c.due_on<=d.today+30 and c.status not in ('complete','not_applicable')
  union all
  select 'training:'||s.id::text||':'||s.starts_at::text, 'Treinos', s.title,
    t.name||' · Treino nas próximas 24 horas', s.starts_at, 'training',t.id,s.id
  from public.training_sessions s join scoped_teams t on t.id=s.team_season_id
  where private.staff_area_allowed('training') and s.starts_at>now() and s.starts_at<=now()+interval '24 hours'
  union all
  select 'match:'||m.id::text||':'||m.kickoff_at::text, 'Jogos', 'Jogo vs. '||m.opponent,
    t.name||' · Jogo nas próximas 24 horas',m.kickoff_at,'matches',t.id,m.id
  from public.matches m join scoped_teams t on t.id=m.team_season_id
  where private.staff_area_allowed('matches') and m.status::text='scheduled'
    and m.kickoff_at>now() and m.kickoff_at<=now()+interval '24 hours'
  union all
  select 'rsvp:'||m.training_session_id::text||':'||m.registration_id::text||':'||m.responded_at::text,
    'Presenças', a.full_name||case m.status when 'confirmed' then ' confirmou presença' when 'absent' then ' comunicou uma ausência' else ' está em dúvida' end,
    t.name||' · '||s.title,m.responded_at,'training',t.id,s.id
  from private.training_rsvp_members m join public.training_sessions s on s.id=m.training_session_id
  join scoped_teams t on t.id=s.team_season_id join public.registrations r on r.id=m.registration_id and r.team_season_id=t.id and r.active
  join public.athletes a on a.id=r.athlete_id and a.club_id=p_club
  where private.can_manage_training_rsvp(s.id) and m.responded_at>=now()-interval '7 days' and m.status is not null
$$;
revoke all on function private.staff_notice_items(uuid) from public, anon, authenticated;

create function public.read_staff_notifications(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.club_id=p_club and p.is_active
    and p.role::text in ('admin','secretary','fiscal','coach','coordinator')) then
    raise exception 'Sem acesso.' using errcode='42501';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.occurred_at desc),'[]'::jsonb) from (
    select n.*, (r.notice_key is not null or b.birthday_key is not null) as read
    from private.staff_notice_items(p_club) n
    left join private.staff_notice_reads r on r.profile_id=(select auth.uid()) and r.notice_key=n.notice_key
    left join public.club_birthday_reads b on b.profile_id=(select auth.uid()) and b.club_id=p_club and 'birthday:'||b.birthday_key=n.notice_key
    order by n.occurred_at desc limit 200
  ) x);
end $$;
create function public.ack_staff_notifications(p_club uuid,p_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.club_id=p_club and p.is_active
    and p.role::text in ('admin','secretary','fiscal','coach','coordinator')) then
    raise exception 'Sem acesso.' using errcode='42501';
  end if;
  insert into private.staff_notice_reads(profile_id,notice_key)
  select (select auth.uid()),n.notice_key from private.staff_notice_items(p_club) n
  where n.notice_key=any(coalesce(p_keys,'{}'::text[])) on conflict do nothing;
end $$;
revoke all on function public.read_staff_notifications(uuid),public.ack_staff_notifications(uuid,text[]) from public,anon,authenticated;
grant execute on function public.read_staff_notifications(uuid),public.ack_staff_notifications(uuid,text[]) to authenticated;
