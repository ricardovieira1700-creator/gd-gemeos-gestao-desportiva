alter table public.athletes
  add column if not exists emergency_contact_name text,
  add column if not exists emergency_contact_phone text;

create or replace function public.update_athlete_profile(
  p_registration_id uuid,
  p_full_name text,
  p_shirt_number smallint,
  p_position text,
  p_injured boolean,
  p_date_of_birth date,
  p_emergency_contact_name text,
  p_emergency_contact_phone text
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
  select r.team_season_id, r.athlete_id
  into target_team_season_id, target_athlete_id
  from public.registrations r
  where r.id = p_registration_id;

  if target_athlete_id is null or not private.can_access_team_season(target_team_season_id) then
    raise exception 'Sem permissão para gerir esta equipa.';
  end if;

  if p_full_name is null or pg_catalog.btrim(p_full_name) = '' then
    raise exception 'O nome do atleta é obrigatório.';
  end if;
  if p_date_of_birth > current_date then
    raise exception 'A data de nascimento não pode estar no futuro.';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_emergency_contact_name, ''))) > 120 then
    raise exception 'O nome do contacto de emergência é demasiado longo.';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_emergency_contact_phone, ''))) > 40 then
    raise exception 'O telefone do contacto de emergência é demasiado longo.';
  end if;

  update public.athletes
  set full_name = pg_catalog.btrim(p_full_name),
      date_of_birth = p_date_of_birth,
      emergency_contact_name = nullif(pg_catalog.btrim(p_emergency_contact_name), ''),
      emergency_contact_phone = nullif(pg_catalog.btrim(p_emergency_contact_phone), ''),
      updated_at = pg_catalog.now()
  where id = target_athlete_id;

  update public.registrations
  set shirt_number = p_shirt_number,
      position = nullif(pg_catalog.btrim(p_position), ''),
      injured = coalesce(p_injured, false)
  where id = p_registration_id;
end;
$$;

revoke all on function public.update_athlete_profile(uuid, text, smallint, text, boolean, date, text, text) from public, anon;
grant execute on function public.update_athlete_profile(uuid, text, smallint, text, boolean, date, text, text) to authenticated;

create table public.athlete_documents (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  file_path text not null unique,
  file_name text not null check (pg_catalog.length(pg_catalog.btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in (
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg', 'image/png', 'image/webp'
  )),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  uploaded_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now()
);
alter table public.athlete_documents enable row level security;
grant select, insert, delete on public.athlete_documents to authenticated;

create policy athlete_documents_read_scope on public.athlete_documents
for select to authenticated
using (private.can_access_registration(registration_id));
create policy athlete_documents_insert_scope on public.athlete_documents
for insert to authenticated
with check (
  private.can_access_registration(registration_id)
  and uploaded_by = (select auth.uid())
);
create policy athlete_documents_delete_scope on public.athlete_documents
for delete to authenticated
using (private.can_access_registration(registration_id));

create table public.athlete_development_records (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  entry_date date not null default current_date,
  focus text not null check (focus in ('technical', 'tactical', 'physical', 'attitude', 'goal')),
  observation text not null check (pg_catalog.length(pg_catalog.btrim(observation)) between 1 and 3000),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now()
);
alter table public.athlete_development_records enable row level security;
grant select, insert, delete on public.athlete_development_records to authenticated;

create policy athlete_development_read_scope on public.athlete_development_records
for select to authenticated
using (private.can_access_registration(registration_id));
create policy athlete_development_insert_scope on public.athlete_development_records
for insert to authenticated
with check (
  private.can_access_registration(registration_id)
  and created_by = (select auth.uid())
);
create policy athlete_development_delete_scope on public.athlete_development_records
for delete to authenticated
using (private.can_access_registration(registration_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'athlete-documents', 'athlete-documents', false, 10485760,
  array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg', 'image/png', 'image/webp'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

create policy athlete_documents_storage_read_scope on storage.objects
for select to authenticated using (
  bucket_id = 'athlete-documents'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_registration(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
create policy athlete_documents_storage_insert_scope on storage.objects
for insert to authenticated with check (
  bucket_id = 'athlete-documents'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_registration(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
create policy athlete_documents_storage_delete_scope on storage.objects
for delete to authenticated using (
  bucket_id = 'athlete-documents'
  and case
    when pg_catalog.split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.can_access_registration(pg_catalog.split_part(name, '/', 1)::uuid)
    else false
  end
);
