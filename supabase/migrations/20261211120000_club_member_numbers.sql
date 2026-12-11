alter table public.club_members
  add column if not exists member_number integer;

with numbered_members as (
  select
    id,
    row_number() over (partition by club_id order by created_at, id)::integer as assigned_number
  from public.club_members
  where member_number is null
)
update public.club_members members
set member_number = numbered_members.assigned_number
from numbered_members
where members.id = numbered_members.id;

alter table public.club_members
  alter column member_number set not null,
  add constraint club_members_member_number_positive
    check (member_number > 0);

create unique index if not exists club_members_club_member_number_uidx
  on public.club_members (club_id, member_number);

create or replace function private.assign_club_member_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.member_number is null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.club_id::text, 0)
    );
    select coalesce(max(m.member_number), 0) + 1
      into new.member_number
    from public.club_members m
    where m.club_id = new.club_id;
  end if;

  return new;
end;
$$;

revoke all on function private.assign_club_member_number()
  from public, anon, authenticated, service_role;

create trigger club_members_assign_member_number
before insert on public.club_members
for each row execute function private.assign_club_member_number();

