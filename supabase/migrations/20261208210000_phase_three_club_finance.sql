create table public.club_members (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  full_name text not null,
  member_type text not null default 'associate' check (member_type in ('associate', 'athlete', 'guardian', 'coach', 'other')),
  email text,
  phone text,
  team_season_id uuid references public.team_seasons(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(full_name)) > 0)
);

create table public.membership_dues (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  member_id uuid not null references public.club_members(id) on delete restrict,
  season_id uuid references public.seasons(id) on delete set null,
  description text not null,
  amount numeric(10, 2) not null check (amount > 0),
  due_date date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(description)) > 0)
);

create table public.member_payments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  membership_due_id uuid not null references public.membership_dues(id) on delete restrict,
  amount numeric(10, 2) not null check (amount > 0),
  paid_at date not null default current_date,
  method text not null check (method in ('cash', 'transfer', 'mbway', 'other')),
  reference text,
  received_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.club_communications (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  title text not null,
  body text not null,
  audience_member_type text check (audience_member_type is null or audience_member_type in ('associate', 'athlete', 'guardian', 'coach', 'other')),
  team_season_id uuid references public.team_seasons(id) on delete set null,
  active_only boolean not null default true,
  status text not null default 'draft' check (status = 'draft'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (pg_catalog.length(pg_catalog.btrim(title)) > 0),
  check (pg_catalog.length(pg_catalog.btrim(body)) > 0)
);

create index club_members_club_active_idx on public.club_members(club_id, active, full_name);
create index membership_dues_club_due_idx on public.membership_dues(club_id, due_date);
create index member_payments_due_idx on public.member_payments(membership_due_id, paid_at);
create index club_communications_club_created_idx on public.club_communications(club_id, created_at desc);

create or replace function private.ensure_club_finance_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'club_members' then
    if new.team_season_id is not null and not exists (
      select 1
      from public.team_seasons ts
      join public.teams t on t.id = ts.team_id
      where ts.id = new.team_season_id and t.club_id = new.club_id
    ) then
      raise exception 'A equipa tem de pertencer ao mesmo clube do sócio.';
    end if;
  elsif tg_table_name = 'membership_dues' then
    if not exists (select 1 from public.club_members m where m.id = new.member_id and m.club_id = new.club_id) then
      raise exception 'O sócio da quota tem de pertencer ao mesmo clube.';
    end if;
    if new.season_id is not null and not exists (
      select 1 from public.seasons s where s.id = new.season_id and s.club_id = new.club_id
    ) then
      raise exception 'A época tem de pertencer ao mesmo clube da quota.';
    end if;
  elsif tg_table_name = 'club_communications' then
    if new.team_season_id is not null and not exists (
      select 1
      from public.team_seasons ts
      join public.teams t on t.id = ts.team_id
      where ts.id = new.team_season_id and t.club_id = new.club_id
    ) then
      raise exception 'A equipa tem de pertencer ao mesmo clube da comunicação.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.ensure_club_finance_scope() from public, anon, authenticated, service_role;
create trigger club_members_club_scope
before insert or update on public.club_members
for each row execute function private.ensure_club_finance_scope();
create trigger membership_dues_club_scope
before insert or update on public.membership_dues
for each row execute function private.ensure_club_finance_scope();
create trigger club_communications_club_scope
before insert or update on public.club_communications
for each row execute function private.ensure_club_finance_scope();

create or replace function private.validate_member_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_club_id uuid;
  due_amount numeric(10, 2);
  paid_amount numeric(10, 2);
begin
  select d.club_id, d.amount
  into target_club_id, due_amount
  from public.membership_dues d
  where d.id = new.membership_due_id
  for update;

  if target_club_id is null or target_club_id <> new.club_id or not private.is_club_admin(target_club_id) then
    raise exception 'Sem permissão para registar este pagamento.';
  end if;

  select coalesce(pg_catalog.sum(p.amount), 0)
  into paid_amount
  from public.member_payments p
  where p.membership_due_id = new.membership_due_id;

  if new.amount <= 0 or paid_amount + new.amount > due_amount then
    raise exception 'O pagamento não pode exceder o valor ainda em dívida.';
  end if;

  return new;
end;
$$;

revoke all on function private.validate_member_payment() from public, anon, authenticated, service_role;
create trigger member_payments_validate_balance
before insert on public.member_payments
for each row execute function private.validate_member_payment();

alter table public.club_members enable row level security;
alter table public.membership_dues enable row level security;
alter table public.member_payments enable row level security;
alter table public.club_communications enable row level security;

revoke all on public.club_members, public.membership_dues, public.member_payments, public.club_communications from anon, authenticated;
grant select, insert, update on public.club_members, public.membership_dues, public.club_communications to authenticated;
grant select, insert on public.member_payments to authenticated;

create policy club_members_admin_read on public.club_members
for select using (private.is_club_admin(club_id));
create policy club_members_admin_insert on public.club_members
for insert with check (private.is_club_admin(club_id));
create policy club_members_admin_update on public.club_members
for update using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));

create policy membership_dues_admin_read on public.membership_dues
for select using (private.is_club_admin(club_id));
create policy membership_dues_admin_insert on public.membership_dues
for insert with check (private.is_club_admin(club_id));
create policy membership_dues_admin_update on public.membership_dues
for update using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));

create policy member_payments_admin_read on public.member_payments
for select using (private.is_club_admin(club_id));
create policy member_payments_admin_insert on public.member_payments
for insert with check (private.is_club_admin(club_id));

create policy club_communications_admin_read on public.club_communications
for select using (private.is_club_admin(club_id));
create policy club_communications_admin_insert on public.club_communications
for insert with check (private.is_club_admin(club_id));
create policy club_communications_admin_update on public.club_communications
for update using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
