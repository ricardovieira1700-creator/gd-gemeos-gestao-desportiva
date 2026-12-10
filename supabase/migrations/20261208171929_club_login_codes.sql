-- Give each club profile a short login code. Password verification still runs through Supabase Auth.
alter table public.profiles add column login_code text;

create sequence private.club_login_code_seq start with 1;

update public.profiles
set login_code = 'GG' || lpad(nextval('private.club_login_code_seq')::text, 3, '0')
where login_code is null;

select setval(
  'private.club_login_code_seq'::regclass,
  coalesce((select max(substring(login_code from 3)::bigint) from public.profiles), 1),
  exists (select 1 from public.profiles)
);

alter table public.profiles
  alter column login_code set not null,
  add constraint profiles_login_code_key unique (login_code),
  add constraint profiles_login_code_format_check check (login_code ~ '^GG[0-9]{3,}$');

create or replace function private.assign_profile_login_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.login_code is null or pg_catalog.btrim(new.login_code) = '' then
    new.login_code := 'GG' || pg_catalog.lpad(pg_catalog.nextval('private.club_login_code_seq'::regclass)::text, 3, '0');
  else
    new.login_code := pg_catalog.upper(pg_catalog.btrim(new.login_code));
  end if;
  return new;
end;
$$;

revoke all on function private.assign_profile_login_code() from public, anon, authenticated, service_role;

create trigger profiles_assign_login_code
before insert on public.profiles
for each row execute function private.assign_profile_login_code();

create table private.club_login_attempts (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  attempt_count integer not null check (attempt_count > 0)
);

revoke all on table private.club_login_attempts from public, anon, authenticated, service_role;

create or replace function public.consume_club_login_attempt(p_ip_hash text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_attempt_count integer;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  delete from private.club_login_attempts
  where window_started_at < pg_catalog.now() - interval '1 day';

  insert into private.club_login_attempts as existing_bucket (ip_hash, window_started_at, attempt_count)
  values (p_ip_hash, pg_catalog.now(), 1)
  on conflict (ip_hash) do update
  set window_started_at = case
        when existing_bucket.window_started_at <= pg_catalog.now() - interval '15 minutes'
          then pg_catalog.now()
        else existing_bucket.window_started_at
      end,
      attempt_count = case
        when existing_bucket.window_started_at <= pg_catalog.now() - interval '15 minutes'
          then 1
        else existing_bucket.attempt_count + 1
      end
  returning attempt_count into v_attempt_count;

  return v_attempt_count <= 30;
end;
$$;

revoke all on function public.consume_club_login_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_club_login_attempt(text) to service_role;
grant usage on schema public to service_role;
