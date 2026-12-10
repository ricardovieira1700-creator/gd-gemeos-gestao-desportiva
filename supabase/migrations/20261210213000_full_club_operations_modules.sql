alter table public.athletes
  add column phone text,
  add column email text,
  add column guardian_name text,
  add column guardian_phone text,
  add column guardian_email text;

alter table public.registrations
  add column federation_number text,
  add column federation_status text not null default 'pending'
    check (federation_status in ('pending', 'active', 'expired', 'suspended')),
  add column registration_expires_on date,
  add column medical_exam_expires_on date;

alter table public.athlete_documents
  add column document_type text not null default 'other',
  add column expires_on date;
alter table public.athlete_documents
  add constraint athlete_documents_document_type_check
  check (document_type in ('registration', 'medical', 'identity', 'consent', 'insurance', 'other'));

alter table public.membership_dues
  add column payment_url text
  check (payment_url is null or payment_url ~* '^https?://');

create table public.club_expenses (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  team_season_id uuid references public.team_seasons(id) on delete set null,
  description text not null check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 200),
  category text not null check (category in ('equipment', 'facilities', 'travel', 'registration', 'medical', 'staff', 'services', 'other')),
  amount numeric(10,2) not null check (amount > 0),
  incurred_on date not null default current_date,
  due_date date,
  paid_at date,
  payment_method text check (payment_method is null or payment_method in ('cash', 'transfer', 'card', 'mbway', 'other')),
  reference text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((paid_at is null and payment_method is null) or paid_at is not null)
);

create table public.club_inventory_items (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  team_season_id uuid references public.team_seasons(id) on delete set null,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 120),
  category text not null default 'other',
  quantity integer not null default 0 check (quantity >= 0),
  unit text not null default 'unidade',
  condition text not null default 'good' check (condition in ('good', 'worn', 'damaged')),
  storage_location text,
  notes text,
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null
);

create table public.club_inventory_movements (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references public.club_inventory_items(id) on delete cascade,
  quantity_change integer not null check (quantity_change <> 0),
  reason text not null check (pg_catalog.length(pg_catalog.btrim(reason)) between 1 and 240),
  changed_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.club_facilities (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null check (pg_catalog.length(pg_catalog.btrim(name)) between 1 and 120),
  facility_type text not null default 'other' check (facility_type in ('pitch', 'indoor', 'gym', 'meeting_room', 'other')),
  address text,
  capacity integer check (capacity is null or capacity > 0),
  notes text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (club_id, name)
);

create table public.facility_bookings (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  facility_id uuid not null references public.club_facilities(id) on delete cascade,
  team_season_id uuid references public.team_seasons(id) on delete set null,
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('requested', 'confirmed', 'cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.facility_maintenance (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  facility_id uuid not null references public.club_facilities(id) on delete cascade,
  description text not null check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 500),
  scheduled_on date not null,
  completed_on date,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.club_sponsors (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  company_name text not null check (pg_catalog.length(pg_catalog.btrim(company_name)) between 1 and 160),
  contact_name text,
  email text,
  phone text,
  support_type text not null default 'financial' check (support_type in ('financial', 'equipment', 'services', 'other')),
  amount numeric(10,2) check (amount is null or amount >= 0),
  starts_on date,
  ends_on date,
  status text not null default 'prospect' check (status in ('prospect', 'active', 'ended')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create table public.club_documents (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  category text not null check (category in ('minutes', 'contract', 'protocol', 'certification', 'finance', 'policy', 'other')),
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 200),
  file_path text not null unique,
  file_name text not null check (pg_catalog.length(pg_catalog.btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 20971520),
  expires_on date,
  uploaded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.club_certification_criteria (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  season_id uuid references public.seasons(id) on delete set null,
  target_stars smallint not null check (target_stars in (3, 4)),
  category text not null check (pg_catalog.length(pg_catalog.btrim(category)) between 1 and 100),
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 200),
  description text,
  points numeric(6,2) not null default 0 check (points between 0 and 100),
  mandatory boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'complete', 'not_applicable')),
  due_on date,
  evidence_document_id uuid references public.club_documents(id) on delete set null,
  notes text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.club_competition_sources (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  team_season_id uuid not null references public.team_seasons(id) on delete cascade,
  provider text not null check (provider in ('AF Braga', 'FPF', 'other')),
  competition_name text not null check (pg_catalog.length(pg_catalog.btrim(competition_name)) between 1 and 160),
  official_competition_id text,
  source_url text check (source_url is null or source_url ~* '^https?://'),
  last_imported_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (team_season_id, competition_name)
);

create table public.club_competition_standings (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.club_competition_sources(id) on delete cascade,
  team_name text not null,
  position smallint not null check (position between 1 and 100),
  played smallint not null default 0 check (played >= 0),
  wins smallint not null default 0 check (wins >= 0),
  draws smallint not null default 0 check (draws >= 0),
  losses smallint not null default 0 check (losses >= 0),
  goals_for smallint not null default 0 check (goals_for >= 0),
  goals_against smallint not null default 0 check (goals_against >= 0),
  points smallint not null default 0 check (points >= 0),
  updated_at timestamptz not null default now(),
  unique (source_id, team_name),
  check (wins + draws + losses <= played)
);

create table public.club_alert_dismissals (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  alert_key text not null,
  dismissed_by uuid not null references public.profiles(id) on delete cascade,
  dismissed_at timestamptz not null default now(),
  unique (club_id, alert_key)
);

create or replace function private.ensure_club_operations_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'club_inventory_items' then
    if new.team_season_id is not null and not exists (
      select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
      where ts.id = new.team_season_id and t.club_id = new.club_id
    ) then raise exception 'A equipa do material tem de pertencer ao clube.'; end if;
  elsif tg_table_name in ('facility_bookings', 'facility_maintenance') then
    if not exists (select 1 from public.club_facilities f where f.id = new.facility_id and f.club_id = new.club_id) then
      raise exception 'A instalação tem de pertencer ao clube.';
    end if;
    if tg_table_name = 'facility_bookings' and new.team_season_id is not null and not exists (
      select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
      where ts.id = new.team_season_id and t.club_id = new.club_id
    ) then raise exception 'A equipa da reserva tem de pertencer ao clube.'; end if;
  elsif tg_table_name = 'club_certification_criteria' then
    if new.season_id is not null and not exists (select 1 from public.seasons s where s.id = new.season_id and s.club_id = new.club_id) then
      raise exception 'A época tem de pertencer ao clube.';
    end if;
    if new.evidence_document_id is not null and not exists (select 1 from public.club_documents d where d.id = new.evidence_document_id and d.club_id = new.club_id) then
      raise exception 'O documento de evidência tem de pertencer ao clube.';
    end if;
  elsif tg_table_name = 'club_competition_sources' then
    if not exists (
      select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
      where ts.id = new.team_season_id and t.club_id = new.club_id
    ) then raise exception 'A equipa da competição tem de pertencer ao clube.'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.ensure_club_operations_scope() from public, anon, authenticated, service_role;

create trigger club_inventory_items_scope before insert or update on public.club_inventory_items
for each row execute function private.ensure_club_operations_scope();
create trigger facility_bookings_scope before insert or update on public.facility_bookings
for each row execute function private.ensure_club_operations_scope();

create or replace function private.prevent_facility_booking_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' then return new; end if;
  perform 1 from public.club_facilities f where f.id = new.facility_id for update;
  if exists (
    select 1 from public.facility_bookings b
    where b.facility_id = new.facility_id
      and b.status <> 'cancelled'
      and b.id <> new.id
      and b.starts_at < new.ends_at
      and new.starts_at < b.ends_at
  ) then raise exception 'A instalação já está reservada nesse horário.'; end if;
  return new;
end;
$$;
revoke all on function private.prevent_facility_booking_overlap() from public, anon, authenticated, service_role;
create trigger facility_bookings_no_overlap before insert or update on public.facility_bookings
for each row execute function private.prevent_facility_booking_overlap();
create trigger facility_maintenance_scope before insert or update on public.facility_maintenance
for each row execute function private.ensure_club_operations_scope();
create trigger certification_criteria_scope before insert or update on public.club_certification_criteria
for each row execute function private.ensure_club_operations_scope();
create trigger competition_sources_scope before insert or update on public.club_competition_sources
for each row execute function private.ensure_club_operations_scope();

create or replace function private.apply_inventory_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_quantity integer;
begin
  update public.club_inventory_items
  set quantity = quantity + new.quantity_change, updated_at = pg_catalog.now()
  where id = new.inventory_item_id and quantity + new.quantity_change >= 0
  returning quantity into new_quantity;
  if new_quantity is null then raise exception 'A quantidade não pode ficar negativa.'; end if;
  return new;
end;
$$;
revoke all on function private.apply_inventory_movement() from public, anon, authenticated, service_role;
create trigger club_inventory_movement_apply before insert on public.club_inventory_movements
for each row execute function private.apply_inventory_movement();

create index club_expenses_club_date_idx on public.club_expenses(club_id, incurred_on desc);
create index club_inventory_items_club_idx on public.club_inventory_items(club_id, team_season_id);
create index club_inventory_movements_item_idx on public.club_inventory_movements(inventory_item_id, created_at desc);
create index facility_bookings_club_date_idx on public.facility_bookings(club_id, starts_at);
create index facility_maintenance_club_date_idx on public.facility_maintenance(club_id, scheduled_on);
create index club_sponsors_club_status_idx on public.club_sponsors(club_id, status, ends_on);
create index club_documents_club_category_idx on public.club_documents(club_id, category, created_at desc);
create index club_certification_club_season_idx on public.club_certification_criteria(club_id, season_id, target_stars, status);
create index club_competition_standings_source_pos_idx on public.club_competition_standings(source_id, position);
create index club_alert_dismissals_club_idx on public.club_alert_dismissals(club_id, dismissed_at desc);
create index registrations_expiry_alert_idx on public.registrations(registration_expires_on, medical_exam_expires_on) where active;
create index athlete_documents_expiry_alert_idx on public.athlete_documents(registration_id, expires_on) where expires_on is not null;

alter table public.club_expenses enable row level security;
alter table public.club_inventory_items enable row level security;
alter table public.club_inventory_movements enable row level security;
alter table public.club_facilities enable row level security;
alter table public.facility_bookings enable row level security;
alter table public.facility_maintenance enable row level security;
alter table public.club_sponsors enable row level security;
alter table public.club_documents enable row level security;
alter table public.club_certification_criteria enable row level security;
alter table public.club_competition_sources enable row level security;
alter table public.club_competition_standings enable row level security;
alter table public.club_alert_dismissals enable row level security;

revoke all on public.club_expenses, public.club_inventory_items, public.club_inventory_movements,
  public.club_facilities, public.facility_bookings, public.facility_maintenance, public.club_sponsors,
  public.club_documents, public.club_certification_criteria, public.club_competition_sources,
  public.club_competition_standings, public.club_alert_dismissals from anon, authenticated;
grant select, insert, update, delete on public.club_expenses, public.club_inventory_items,
  public.club_facilities, public.facility_bookings, public.facility_maintenance, public.club_sponsors,
  public.club_documents, public.club_certification_criteria, public.club_competition_sources,
  public.club_competition_standings, public.club_alert_dismissals to authenticated;
grant select, insert on public.club_inventory_movements to authenticated;

create policy club_expenses_admin_all on public.club_expenses for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_inventory_items_admin_all on public.club_inventory_items for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_inventory_movements_admin_read on public.club_inventory_movements for select to authenticated
using (exists (select 1 from public.club_inventory_items i where i.id = inventory_item_id and private.is_club_admin(i.club_id)));
create policy club_inventory_movements_admin_insert on public.club_inventory_movements for insert to authenticated
with check (changed_by = (select auth.uid()) and exists (select 1 from public.club_inventory_items i where i.id = inventory_item_id and private.is_club_admin(i.club_id)));
create policy club_facilities_admin_all on public.club_facilities for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy facility_bookings_admin_all on public.facility_bookings for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy facility_maintenance_admin_all on public.facility_maintenance for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_sponsors_admin_all on public.club_sponsors for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_documents_admin_all on public.club_documents for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_certification_admin_all on public.club_certification_criteria for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_competition_sources_admin_all on public.club_competition_sources for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy club_competition_standings_admin_all on public.club_competition_standings for all to authenticated
using (exists (select 1 from public.club_competition_sources s where s.id = source_id and private.is_club_admin(s.club_id)))
with check (exists (select 1 from public.club_competition_sources s where s.id = source_id and private.is_club_admin(s.club_id)));
create policy club_alert_dismissals_admin_all on public.club_alert_dismissals for all to authenticated
using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id) and dismissed_by = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-documents', 'club-documents', false, 20971520,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;

create policy club_documents_storage_read_admin on storage.objects for select to authenticated using (
  bucket_id = 'club-documents' and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.is_club_admin(pg_catalog.split_part(name, '/', 1)::uuid) else false end
);
create policy club_documents_storage_insert_admin on storage.objects for insert to authenticated with check (
  bucket_id = 'club-documents' and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.is_club_admin(pg_catalog.split_part(name, '/', 1)::uuid) else false end
);
create policy club_documents_storage_delete_admin on storage.objects for delete to authenticated using (
  bucket_id = 'club-documents' and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.is_club_admin(pg_catalog.split_part(name, '/', 1)::uuid) else false end
);

create or replace function public.update_full_athlete_profile(
  p_registration_id uuid,
  p_full_name text,
  p_shirt_number smallint,
  p_position text,
  p_injured boolean,
  p_date_of_birth date,
  p_phone text,
  p_email text,
  p_emergency_contact_name text,
  p_emergency_contact_phone text,
  p_guardian_name text,
  p_guardian_phone text,
  p_guardian_email text,
  p_federation_number text,
  p_federation_status text,
  p_registration_expires_on date,
  p_medical_exam_expires_on date
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_team_season_id uuid;
  target_athlete_id uuid;
begin
  select r.team_season_id, r.athlete_id into target_team_season_id, target_athlete_id
  from public.registrations r where r.id = p_registration_id;
  if target_athlete_id is null or not private.can_access_team_season(target_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;
  if p_full_name is null or pg_catalog.btrim(p_full_name) = '' then raise exception 'O nome do atleta é obrigatório.'; end if;
  if p_date_of_birth > current_date then raise exception 'A data de nascimento não pode estar no futuro.'; end if;
  if p_federation_status not in ('pending', 'active', 'expired', 'suspended') then raise exception 'Estado de inscrição inválido.'; end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_phone, ''))) > 40 or pg_catalog.length(pg_catalog.btrim(coalesce(p_guardian_phone, ''))) > 40 then raise exception 'O telefone é demasiado longo.'; end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_email, ''))) > 254 or pg_catalog.length(pg_catalog.btrim(coalesce(p_guardian_email, ''))) > 254 then raise exception 'O email é demasiado longo.'; end if;
  update public.athletes set
    full_name = pg_catalog.btrim(p_full_name), date_of_birth = p_date_of_birth,
    phone = nullif(pg_catalog.btrim(p_phone), ''), email = nullif(pg_catalog.btrim(p_email), ''),
    emergency_contact_name = nullif(pg_catalog.btrim(p_emergency_contact_name), ''),
    emergency_contact_phone = nullif(pg_catalog.btrim(p_emergency_contact_phone), ''),
    guardian_name = nullif(pg_catalog.btrim(p_guardian_name), ''),
    guardian_phone = nullif(pg_catalog.btrim(p_guardian_phone), ''), guardian_email = nullif(pg_catalog.btrim(p_guardian_email), ''),
    updated_at = pg_catalog.now()
  where id = target_athlete_id;
  update public.registrations set
    shirt_number = p_shirt_number, position = nullif(pg_catalog.btrim(p_position), ''), injured = coalesce(p_injured, false),
    federation_number = nullif(pg_catalog.btrim(p_federation_number), ''), federation_status = p_federation_status,
    registration_expires_on = p_registration_expires_on, medical_exam_expires_on = p_medical_exam_expires_on
  where id = p_registration_id;
end;
$$;
revoke all on function public.update_full_athlete_profile(uuid,text,smallint,text,boolean,date,text,text,text,text,text,text,text,text,text,date,date) from public, anon;
grant execute on function public.update_full_athlete_profile(uuid,text,smallint,text,boolean,date,text,text,text,text,text,text,text,text,text,date,date) to authenticated;
