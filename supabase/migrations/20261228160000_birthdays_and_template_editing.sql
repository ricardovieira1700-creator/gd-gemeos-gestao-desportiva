-- Club-wide birthday inbox and editable WhatsApp presets.
alter table public.wa_local_templates add column preset_key text;
create unique index wa_local_templates_preset_unique on public.wa_local_templates(club_id,preset_key) where preset_key is not null;

create function public.wa_local_preset_save(p_club uuid,p_key text,p_name text,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_key is null or p_key not in ('welcome','birthday','due','overdue','payment','renewal','event','general')
  or p_name is null or length(btrim(p_name)) not between 1 and 80 or p_body is null
  or length(btrim(p_body)) not between 1 and 2000 or position('{' in replace(p_body,'{nome}',''))>0
  or position('}' in replace(p_body,'{nome}',''))>0 then raise exception 'Nome ou mensagem inválidos.'; end if;
 insert into public.wa_local_templates(club_id,preset_key,name,body,created_by)
 values(p_club,p_key,btrim(p_name),btrim(p_body),auth.uid())
 on conflict(club_id,preset_key) where preset_key is not null
 do update set name=excluded.name,body=excluded.body,updated_at=now() returning id into result;
 return result;
end; $$;
revoke all on function public.wa_local_preset_save(uuid,text,text,text) from public,anon;
grant execute on function public.wa_local_preset_save(uuid,text,text,text) to authenticated;

create table public.club_birthday_reads (
 club_id uuid not null references public.clubs(id) on delete cascade,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 birthday_key text not null, read_at timestamptz not null default now(),
 primary key(club_id,profile_id,birthday_key)
);
alter table public.club_birthday_reads enable row level security;
revoke all on public.club_birthday_reads from public,anon,authenticated,service_role;

create function private.club_birthdays_today(p_club uuid)
returns table(birthday_key text,person_name text,person_type text)
language sql stable set search_path='' as $$
 with day as (select (now() at time zone 'Europe/Lisbon')::date as d),
 people as (
  select 'athlete:'||a.id::text as identity,a.full_name as name,
   case when exists(select 1 from public.club_members m where m.club_id=p_club and m.athlete_id=a.id and m.member_type='associate' and m.active)
    then 'Atleta · Sócio' else 'Atleta' end as kind,
   coalesce(a.date_of_birth,(select m.date_of_birth from public.club_members m where m.club_id=p_club and m.athlete_id=a.id and m.active limit 1)) as dob
  from public.athletes a where a.club_id=p_club
  union all
  select 'member:'||m.id::text,m.full_name,'Sócio',m.date_of_birth
  from public.club_members m where m.club_id=p_club and m.member_type='associate' and m.active and m.athlete_id is null
 )
 select identity||':'||day.d::text,name,kind from people cross join day
 where dob is not null and extract(month from dob)=extract(month from day.d)
  and extract(day from dob)=extract(day from day.d);
$$;
revoke all on function private.club_birthdays_today(uuid) from public,anon,authenticated;
create function public.read_club_birthdays(p_club uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('key',b.birthday_key,'name',b.person_name,
  'type',b.person_type,'read',r.birthday_key is not null) order by b.person_name),'[]'::jsonb)
 from private.club_birthdays_today(p_club) b left join public.club_birthday_reads r
 on r.club_id=p_club and r.profile_id=auth.uid() and r.birthday_key=b.birthday_key);
end; $$;
create function public.ack_club_birthdays(p_club uuid,p_keys text[]) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 insert into public.club_birthday_reads(club_id,profile_id,birthday_key)
 select p_club,auth.uid(),birthday_key from private.club_birthdays_today(p_club) where birthday_key=any(coalesce(p_keys,'{}'))
 on conflict do nothing;
 return true;
end; $$;
revoke all on function public.read_club_birthdays(uuid),public.ack_club_birthdays(uuid,text[]) from public,anon;
grant execute on function public.read_club_birthdays(uuid),public.ack_club_birthdays(uuid,text[]) to authenticated;
