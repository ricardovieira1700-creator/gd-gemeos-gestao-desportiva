alter type public.app_role add value if not exists 'secretary';
alter type public.app_role add value if not exists 'fiscal';
alter type public.app_role add value if not exists 'coordinator';

alter table public.profiles
  add column if not exists is_active boolean not null default true;

alter table public.profiles drop constraint if exists profiles_staff_roles_only;
alter table public.profiles
  add constraint profiles_staff_roles_only
  check (role::text in (
    'admin', 'secretary', 'fiscal', 'coordinator', 'coach',
    'health_staff', 'wellbeing_staff'
  ));

create or replace function private.is_club_admin(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.club_id = target_club_id
      and p.role::text = 'admin'
      and p.is_active
  );
$$;

create or replace function private.can_access_team_season(target_team_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_seasons ts
    join public.teams t on t.id = ts.team_id
    join public.profiles p on p.club_id = t.club_id
    where ts.id = target_team_season_id
      and p.id = (select auth.uid())
      and p.is_active
      and (
        p.role::text = 'admin'
        or (
          p.role::text in ('coach', 'coordinator')
          and exists (
            select 1
            from public.team_assignments ta
            where ta.profile_id = p.id
              and ta.team_season_id = ts.id
          )
        )
      )
  );
$$;

create or replace function private.can_manage_club_finance(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.club_id = target_club_id
      and p.is_active
      and p.role::text in ('admin', 'secretary')
  );
$$;

create or replace function private.can_read_club_finance(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.club_id = target_club_id
      and p.is_active
      and p.role::text in ('admin', 'secretary', 'fiscal')
  );
$$;

create or replace function public.update_staff_membership(
  p_club_id uuid,
  p_target_user_id uuid,
  p_actor_id uuid,
  p_full_name text,
  p_role text,
  p_is_active boolean,
  p_team_season_ids uuid[] default '{}'::uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active boolean;
  active_admin_count integer;
  distinct_assignment_count integer;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor_id and p.club_id = p_club_id
      and p.role::text = 'admin' and p.is_active
  ) then
    raise exception 'Sem permissão para gerir contas deste clube.';
  end if;

  if p_role is null or p_role not in ('admin', 'secretary', 'fiscal', 'coordinator', 'coach', 'health_staff', 'wellbeing_staff')
     or p_full_name is null or pg_catalog.length(pg_catalog.btrim(p_full_name)) not between 1 and 120 then
    raise exception 'Os dados da conta não são válidos.';
  end if;

  if coalesce(pg_catalog.cardinality(p_team_season_ids), 0) > 20 then
    raise exception 'Podes associar a conta a um máximo de 20 equipas.';
  end if;
  select count(distinct team_season_id)::integer
  into distinct_assignment_count
  from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(team_season_id);

  if distinct_assignment_count <> coalesce(pg_catalog.cardinality(p_team_season_ids), 0) then
    raise exception 'A lista de equipas contém associações repetidas.';
  end if;
  if p_role not in ('coach', 'coordinator') and distinct_assignment_count > 0 then
    raise exception 'Só treinadores e coordenadores podem ser associados a equipas.';
  end if;
  if exists (
    select 1
    from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(id)
    where not exists (
      select 1 from public.team_seasons ts
      join public.teams t on t.id = ts.team_id
      where ts.id = selected.id and t.club_id = p_club_id
    )
  ) then
    raise exception 'Uma ou mais equipas não pertencem a este clube.';
  end if;

  select p.role::text, p.is_active into target_role, target_active
  from public.profiles p
  where p.id = p_target_user_id and p.club_id = p_club_id
  for update;
  if target_role is null then
    raise exception 'A conta não pertence a este clube.';
  end if;
  if p_target_user_id = p_actor_id and (p_role <> 'admin' or not p_is_active) then
    raise exception 'Não podes retirar a tua própria função de direção nem desativar a tua conta.';
  end if;

  if target_role = 'admin' and target_active and (p_role <> 'admin' or not p_is_active) then
    perform p.id from public.profiles p
    where p.club_id = p_club_id and p.role::text = 'admin' and p.is_active
    order by p.id for update;
    select count(*)::integer into active_admin_count
    from public.profiles p
    where p.club_id = p_club_id and p.role::text = 'admin' and p.is_active;
    if active_admin_count <= 1 then
      raise exception 'O clube tem de manter pelo menos uma conta de direção ativa.';
    end if;
  end if;

  update public.profiles
  set full_name = pg_catalog.btrim(p_full_name),
      role = p_role::public.app_role,
      is_active = p_is_active
  where id = p_target_user_id and club_id = p_club_id;

  if not p_is_active and target_role = p_role and p_role in ('coach', 'coordinator') then
    return;
  end if;

  delete from public.team_assignments where profile_id = p_target_user_id;
  if p_is_active and p_role in ('coach', 'coordinator') then
    insert into public.team_assignments(profile_id, team_season_id)
    select p_target_user_id, selected.id
    from pg_catalog.unnest(coalesce(p_team_season_ids, '{}'::uuid[])) selected(id);
  end if;
end;
$$;

revoke all on function private.can_manage_club_finance(uuid) from public, anon;
revoke all on function private.can_read_club_finance(uuid) from public, anon;
revoke all on function public.update_staff_membership(uuid, uuid, uuid, text, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function private.can_manage_club_finance(uuid) to authenticated, service_role;
grant execute on function private.can_read_club_finance(uuid) to authenticated, service_role;
grant execute on function public.update_staff_membership(uuid, uuid, uuid, text, text, boolean, uuid[]) to service_role;

create or replace function private.ensure_team_assignment_role_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  target_active boolean;
  target_club_id uuid;
begin
  select p.role::text, p.is_active, t.club_id
  into target_role, target_active, target_club_id
  from public.profiles p
  join public.team_seasons ts on ts.id = new.team_season_id
  join public.teams t on t.id = ts.team_id
  where p.id = new.profile_id;

  if target_role is null or target_club_id is null or not target_active
     or target_role not in ('coach', 'coordinator') then
    raise exception 'Só treinadores e coordenadores ativos podem ser associados a equipas.';
  end if;

  return new;
end;
$$;

revoke all on function private.ensure_team_assignment_role_scope() from public, anon, authenticated, service_role;
create trigger team_assignment_staff_role_scope
before insert or update on public.team_assignments
for each row execute function private.ensure_team_assignment_role_scope();

alter policy profiles_read_self_or_admin on public.profiles using (
  id = (select auth.uid()) or private.is_club_admin(club_id)
);

alter policy team_assignments_read_scope on public.team_assignments using (
  (
    profile_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_active
    )
  )
  or private.can_access_team_season(team_season_id)
);

alter function private.can_access_sensitive_domain(uuid, text) set search_path = '';
create or replace function private.can_access_sensitive_domain(
  target_team_season_id uuid,
  target_domain text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sensitive_access_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.team_season_id = target_team_season_id
      and a.domain = target_domain
      and p.id = (select auth.uid())
      and p.is_active
      and p.role::text = case target_domain
        when 'health' then 'health_staff'
        when 'wellbeing' then 'wellbeing_staff'
        else ''
      end
  );
$$;

create or replace function private.can_access_sensitive_team_season(target_team_season_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sensitive_access_assignments a
    join public.profiles p on p.id = a.profile_id
    where a.team_season_id = target_team_season_id
      and p.id = (select auth.uid())
      and p.is_active
      and (
        (a.domain = 'health' and p.role::text = 'health_staff')
        or (a.domain = 'wellbeing' and p.role::text = 'wellbeing_staff')
      )
  );
$$;

alter policy sensitive_access_assignment_read on public.sensitive_access_assignments using (
  (profile_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active
  ))
  or private.is_club_admin(club_id)
);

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

  if target_club_id is null or target_club_id <> new.club_id
     or not private.can_manage_club_finance(target_club_id) then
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

drop policy if exists club_members_admin_read on public.club_members;
drop policy if exists club_members_admin_insert on public.club_members;
drop policy if exists club_members_admin_update on public.club_members;
drop policy if exists membership_dues_admin_read on public.membership_dues;
drop policy if exists membership_dues_admin_insert on public.membership_dues;
drop policy if exists membership_dues_admin_update on public.membership_dues;
drop policy if exists member_payments_admin_read on public.member_payments;
drop policy if exists member_payments_admin_insert on public.member_payments;
drop policy if exists club_communications_admin_read on public.club_communications;
drop policy if exists club_communications_admin_insert on public.club_communications;
drop policy if exists club_communications_admin_update on public.club_communications;

create policy club_members_finance_read on public.club_members
for select to authenticated using (private.can_manage_club_finance(club_id));
create policy club_members_finance_insert on public.club_members
for insert to authenticated with check (private.can_manage_club_finance(club_id));
create policy club_members_finance_update on public.club_members
for update to authenticated using (private.can_manage_club_finance(club_id))
with check (private.can_manage_club_finance(club_id));

create policy membership_dues_finance_read on public.membership_dues
for select to authenticated using (private.can_read_club_finance(club_id));
create policy membership_dues_finance_insert on public.membership_dues
for insert to authenticated with check (private.can_manage_club_finance(club_id));
create policy membership_dues_finance_update on public.membership_dues
for update to authenticated using (private.can_manage_club_finance(club_id))
with check (private.can_manage_club_finance(club_id));

create policy member_payments_finance_read on public.member_payments
for select to authenticated using (private.can_read_club_finance(club_id));
create policy member_payments_finance_insert on public.member_payments
for insert to authenticated with check (private.can_manage_club_finance(club_id));

create policy club_communications_finance_read on public.club_communications
for select to authenticated using (private.can_manage_club_finance(club_id));
create policy club_communications_finance_insert on public.club_communications
for insert to authenticated with check (private.can_manage_club_finance(club_id));
create policy club_communications_finance_update on public.club_communications
for update to authenticated using (private.can_manage_club_finance(club_id))
with check (private.can_manage_club_finance(club_id));

drop policy if exists club_expenses_admin_all on public.club_expenses;
create policy club_expenses_finance_read on public.club_expenses for select to authenticated
using (private.can_read_club_finance(club_id));
create policy club_expenses_finance_insert on public.club_expenses for insert to authenticated
with check (private.can_manage_club_finance(club_id));
create policy club_expenses_finance_update on public.club_expenses for update to authenticated
using (private.can_manage_club_finance(club_id)) with check (private.can_manage_club_finance(club_id));
create policy club_expenses_finance_delete on public.club_expenses for delete to authenticated
using (private.can_manage_club_finance(club_id));

grant select on public.club_expenses to authenticated;

create index if not exists profiles_club_active_role_idx
  on public.profiles(club_id, is_active, role);
