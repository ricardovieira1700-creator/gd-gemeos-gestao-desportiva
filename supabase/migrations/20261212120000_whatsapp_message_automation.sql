create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.club_members
  add column if not exists whatsapp_opt_in_at timestamptz,
  add column if not exists whatsapp_opt_out_at timestamptz;

alter table public.club_communications
  add column if not exists scheduled_at timestamptz,
  add column if not exists whatsapp_template_name text,
  add column if not exists whatsapp_template_language text,
  add column if not exists sent_at timestamptz,
  add column if not exists send_error text;

alter table public.club_communications
  drop constraint if exists club_communications_status_check,
  add constraint club_communications_status_check
    check (status in ('draft', 'scheduled', 'processing', 'sent', 'failed', 'cancelled')),
  add constraint club_communications_scheduled_fields_check
    check (
      status not in ('scheduled', 'processing', 'sent', 'failed')
      or (
        scheduled_at is not null
        and whatsapp_template_name ~ '^[a-z0-9_]{3,512}$'
        and whatsapp_template_language ~ '^[a-zA-Z0-9_]{2,16}$'
      )
    );

create index if not exists club_communications_due_idx
  on public.club_communications(status, scheduled_at)
  where status in ('scheduled', 'processing');

create table if not exists public.club_message_deliveries (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  communication_id uuid not null references public.club_communications(id) on delete cascade,
  member_id uuid not null references public.club_members(id) on delete restrict,
  phone_e164 text,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  provider_message_id text,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (communication_id, member_id)
);

create index if not exists club_message_deliveries_queue_idx
  on public.club_message_deliveries(status, created_at)
  where status in ('pending', 'sending');

alter table public.club_message_deliveries enable row level security;
revoke all on public.club_message_deliveries from anon, authenticated;
grant select on public.club_message_deliveries to authenticated;
grant all on public.club_message_deliveries to service_role;

create policy club_message_deliveries_finance_read
  on public.club_message_deliveries
  for select to authenticated
  using (private.can_manage_club_finance(club_id));

create or replace function private.upsert_whatsapp_vault_secret(
  p_name text,
  p_value text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing_id uuid;
begin
  select s.id into existing_id
  from vault.secrets s
  where s.name = p_name;

  if existing_id is null then
    perform vault.create_secret(p_value, p_name, 'GD Gémeos WhatsApp automation');
  else
    perform vault.update_secret(existing_id, p_value, p_name, 'GD Gémeos WhatsApp automation');
  end if;
end;
$$;

revoke all on function private.upsert_whatsapp_vault_secret(text, text)
  from public, anon, authenticated, service_role;

create or replace function public.configure_whatsapp_automation(
  p_access_token text,
  p_phone_number_id text,
  p_project_url text,
  p_publishable_key text,
  p_dispatch_secret text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_access_token is null or pg_catalog.length(p_access_token) < 20 or pg_catalog.length(p_access_token) > 5000
     or p_phone_number_id is null or p_phone_number_id !~ '^[0-9]{5,30}$'
     or p_project_url is null or p_project_url !~ '^https://[a-z0-9-]+[.]supabase[.]co$'
     or p_publishable_key is null or pg_catalog.length(p_publishable_key) < 20
     or p_dispatch_secret is null or pg_catalog.length(p_dispatch_secret) < 32 then
    raise exception 'A configuração da integração WhatsApp não é válida.';
  end if;

  perform private.upsert_whatsapp_vault_secret('whatsapp_access_token', p_access_token);
  perform private.upsert_whatsapp_vault_secret('whatsapp_phone_number_id', p_phone_number_id);
  perform private.upsert_whatsapp_vault_secret('whatsapp_project_url', p_project_url);
  perform private.upsert_whatsapp_vault_secret('whatsapp_publishable_key', p_publishable_key);
  perform private.upsert_whatsapp_vault_secret('whatsapp_dispatch_secret', p_dispatch_secret);

  perform cron.schedule(
    'whatsapp-campaign-dispatch',
    '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_project_url')
          || '/functions/v1/whatsapp-automation',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_publishable_key'),
          'x-automation-key', (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_dispatch_secret')
        ),
        body := '{"action":"dispatch"}'::jsonb,
        timeout_milliseconds := 10000
      );
    $job$
  );
end;
$$;

create or replace function public.read_whatsapp_automation_config()
returns table(access_token text, phone_number_id text, dispatch_secret text)
language sql
security definer
set search_path = ''
as $$
  select
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_access_token'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_phone_number_id'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_dispatch_secret');
$$;

create or replace function public.whatsapp_automation_is_configured()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select
    exists (select 1 from vault.decrypted_secrets where name = 'whatsapp_access_token')
    and exists (select 1 from vault.decrypted_secrets where name = 'whatsapp_phone_number_id')
    and exists (select 1 from vault.decrypted_secrets where name = 'whatsapp_dispatch_secret');
$$;

revoke all on function public.configure_whatsapp_automation(text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.read_whatsapp_automation_config()
  from public, anon, authenticated;
revoke all on function public.whatsapp_automation_is_configured()
  from public, anon, authenticated;

grant execute on function public.configure_whatsapp_automation(text, text, text, text, text)
  to service_role;
grant execute on function public.read_whatsapp_automation_config()
  to service_role;
grant execute on function public.whatsapp_automation_is_configured()
  to service_role;

