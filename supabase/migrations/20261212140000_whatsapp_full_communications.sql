alter table public.club_members
  add column if not exists date_of_birth date,
  add column if not exists membership_renewal_date date,
  add column if not exists whatsapp_opt_in_source text,
  add column if not exists whatsapp_opt_in_purpose text,
  add column if not exists whatsapp_opt_out_source text;

update public.club_members
set whatsapp_opt_in_source = 'legacy_unverified',
    whatsapp_opt_in_purpose = 'Consentimento anterior sem origem/finalidade registada; confirmar novamente.'
where whatsapp_opt_in_at is not null
  and (whatsapp_opt_in_source is null or whatsapp_opt_in_purpose is null);

alter table public.club_members
  drop constraint if exists club_members_whatsapp_consent_provenance_check,
  add constraint club_members_whatsapp_consent_provenance_check
    check (
      whatsapp_opt_in_at is null
      or (
        nullif(pg_catalog.btrim(whatsapp_opt_in_source), '') is not null
        and nullif(pg_catalog.btrim(whatsapp_opt_in_purpose), '') is not null
      )
    );

alter table public.club_communications
  add column if not exists send_type text not null default 'manual',
  add column if not exists audience_filter text not null default 'all',
  add column if not exists recipient_member_ids uuid[] not null default '{}',
  add column if not exists template_variables text[] not null default '{}',
  add column if not exists template_id uuid,
  add column if not exists template_revision integer,
  add column if not exists template_category text,
  add column if not exists automation_event_id uuid,
  drop constraint if exists club_communications_send_type_check,
  add constraint club_communications_send_type_check
    check (send_type in ('manual', 'automation', 'test')),
  drop constraint if exists club_communications_audience_filter_check,
  add constraint club_communications_audience_filter_check
    check (audience_filter in ('all', 'active', 'inactive', 'arrears', 'regularized', 'birthdays', 'selected')),
  drop constraint if exists club_communications_template_category_check,
  add constraint club_communications_template_category_check
    check (template_category is null or template_category in ('utility', 'marketing', 'authentication')),
  drop constraint if exists club_communications_scheduled_fields_check,
  add constraint club_communications_scheduled_fields_check
    check (
      status not in ('scheduled', 'processing', 'sent', 'failed')
      or (
        scheduled_at is not null
        and pg_catalog.length(whatsapp_template_name) between 3 and 512
        and whatsapp_template_name !~ '[^a-z0-9_]'
        and whatsapp_template_language ~ '^[a-zA-Z0-9_]{2,16}$'
      )
    );

create table if not exists public.whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null,
  meta_name text not null,
  language text not null default 'pt_PT',
  category text not null default 'utility'
    check (category in ('utility', 'marketing', 'authentication')),
  body text not null,
  status text not null default 'local'
    check (status in ('local', 'pending', 'approved', 'rejected', 'paused', 'disabled', 'archived')),
  meta_template_id text,
  quality_score text,
  approval_reason text,
  revision integer not null default 1 check (revision > 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (club_id, meta_name, language),
  check (pg_catalog.length(meta_name) between 3 and 512 and meta_name !~ '[^a-z0-9_]'),
  check (language ~ '^[a-zA-Z0-9_]{2,16}$'),
  check (pg_catalog.length(pg_catalog.btrim(body)) between 1 and 1024)
);

create table if not exists public.club_whatsapp_automations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  trigger_type text not null check (trigger_type in (
    'welcome', 'birthday', 'payment_confirmation', 'due_before',
    'overdue_notice', 'monthly_overdue', 'annual_renewal'
  )),
  enabled boolean not null default false,
  template_id uuid references public.whatsapp_templates(id) on delete set null,
  time_local time not null default '09:00',
  days_offset integer not null default 7 check (days_offset between 0 and 365),
  frequency_days integer not null default 30 check (frequency_days between 1 and 365),
  active_members_only boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (club_id, trigger_type)
);

create table if not exists public.club_whatsapp_automation_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  automation_id uuid not null references public.club_whatsapp_automations(id) on delete cascade,
  member_id uuid not null references public.club_members(id) on delete cascade,
  membership_due_id uuid references public.membership_dues(id) on delete set null,
  member_payment_id uuid references public.member_payments(id) on delete set null,
  event_key text not null,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'sent', 'skipped', 'failed')),
  skip_reason text,
  communication_id uuid references public.club_communications(id) on delete set null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  processing_at timestamptz,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (automation_id, event_key)
);

alter table public.club_communications
  add constraint club_communications_template_id_fkey
    foreign key (template_id) references public.whatsapp_templates(id) on delete set null,
  add constraint club_communications_automation_event_id_fkey
    foreign key (automation_event_id) references public.club_whatsapp_automation_events(id) on delete set null;

create unique index if not exists club_communications_automation_event_uidx
  on public.club_communications(automation_event_id)
  where automation_event_id is not null;

alter table public.club_message_deliveries
  add column if not exists rendered_message text,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists failure_code text,
  add column if not exists attempt_started_at timestamptz,
  add column if not exists recipient_country_code text,
  add column if not exists pricing_category text,
  add column if not exists estimated_cost numeric(12, 6),
  add column if not exists cost_currency text;

alter table public.club_message_deliveries
  drop constraint if exists club_message_deliveries_status_check,
  add constraint club_message_deliveries_status_check
    check (status in ('pending', 'sending', 'sent', 'delivered', 'read', 'failed', 'skipped', 'cancelled'));

create unique index if not exists club_message_deliveries_provider_message_uidx
  on public.club_message_deliveries(provider_message_id)
  where provider_message_id is not null;

create table if not exists public.club_whatsapp_consent_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  member_id uuid not null references public.club_members(id) on delete cascade,
  action text not null check (action in ('opt_in', 'opt_out')),
  source text not null,
  purpose text not null,
  recorded_by uuid references public.profiles(id) on delete set null,
  occurred_at timestamptz not null default now()
);

create table if not exists public.club_whatsapp_settings (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  phone_number_id text not null,
  waba_id text not null,
  display_phone_number text,
  business_name text,
  connected boolean not null default false,
  last_verified_at timestamptz,
  last_connection_error text,
  updated_at timestamptz not null default now()
);

create table if not exists public.club_whatsapp_rates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  country_calling_code text not null default '351',
  category text not null check (category in ('utility', 'marketing', 'authentication')),
  unit_rate numeric(12, 6) not null check (unit_rate >= 0),
  currency text not null default 'EUR' check (currency = 'EUR'),
  effective_from date not null default current_date,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (country_calling_code ~ '^[1-9][0-9]{0,2}$'),
  unique (club_id, country_calling_code, category, effective_from)
);

create table if not exists public.club_whatsapp_test_messages (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  recipient_phone text not null,
  template_id uuid references public.whatsapp_templates(id) on delete set null,
  provider_message_id text,
  status text not null check (status in ('sent', 'delivered', 'read', 'failed')),
  error_message text,
  recipient_opt_in_at timestamptz not null,
  opt_in_purpose text not null,
  delivered_at timestamptz,
  read_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.club_whatsapp_webhook_receipts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references public.clubs(id) on delete cascade,
  event_key text not null unique,
  event_type text not null,
  received_at timestamptz not null default now()
);

alter table public.whatsapp_templates enable row level security;
alter table public.club_whatsapp_automations enable row level security;
alter table public.club_whatsapp_automation_events enable row level security;
alter table public.club_whatsapp_consent_events enable row level security;
alter table public.club_whatsapp_settings enable row level security;
alter table public.club_whatsapp_rates enable row level security;
alter table public.club_whatsapp_test_messages enable row level security;
alter table public.club_whatsapp_webhook_receipts enable row level security;

revoke all on public.whatsapp_templates, public.club_whatsapp_automations,
  public.club_whatsapp_automation_events, public.club_whatsapp_consent_events,
  public.club_whatsapp_settings, public.club_whatsapp_rates,
  public.club_whatsapp_test_messages, public.club_whatsapp_webhook_receipts
  from anon, authenticated;

grant select, insert, update, delete on public.whatsapp_templates,
  public.club_whatsapp_automations, public.club_whatsapp_rates to authenticated;
grant select on public.club_whatsapp_consent_events to authenticated;
grant select on public.club_whatsapp_test_messages to authenticated;
grant select on public.club_whatsapp_settings to authenticated;
grant all on public.club_whatsapp_automation_events,
  public.club_whatsapp_webhook_receipts to service_role;
grant all on public.club_whatsapp_settings, public.club_whatsapp_test_messages to service_role;

create policy whatsapp_templates_finance_manage on public.whatsapp_templates
  for all to authenticated using (private.can_manage_club_finance(club_id))
  with check (private.can_manage_club_finance(club_id));
create policy club_whatsapp_automations_finance_manage on public.club_whatsapp_automations
  for all to authenticated using (private.can_manage_club_finance(club_id))
  with check (private.can_manage_club_finance(club_id));
create policy club_whatsapp_consent_finance_read on public.club_whatsapp_consent_events
  for select to authenticated using (private.can_manage_club_finance(club_id));
create policy club_whatsapp_settings_finance_read on public.club_whatsapp_settings
  for select to authenticated using (private.can_manage_club_finance(club_id));
create policy club_whatsapp_rates_finance_manage on public.club_whatsapp_rates
  for all to authenticated using (private.can_manage_club_finance(club_id))
  with check (private.can_manage_club_finance(club_id));
create policy club_whatsapp_test_finance_read on public.club_whatsapp_test_messages
  for select to authenticated using (private.can_manage_club_finance(club_id));

create or replace function public.record_whatsapp_consent(
  p_member_id uuid,
  p_opted_in boolean,
  p_source text default null,
  p_purpose text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_club_id uuid;
begin
  if auth.uid() is null then
    raise exception 'É necessário iniciar sessão.';
  end if;

  select m.club_id into target_club_id
  from public.club_members m where m.id = p_member_id;

  if target_club_id is null or not private.can_manage_club_finance(target_club_id) then
    raise exception 'Sem permissão para atualizar a autorização.';
  end if;

  if p_opted_in and (nullif(pg_catalog.btrim(p_source), '') is null
                     or nullif(pg_catalog.btrim(p_purpose), '') is null) then
    raise exception 'Indica a origem e a finalidade da autorização.';
  end if;

  if p_opted_in then
    update public.club_members
    set whatsapp_opt_in_at = now(), whatsapp_opt_out_at = null,
        whatsapp_opt_in_source = pg_catalog.btrim(p_source),
        whatsapp_opt_in_purpose = pg_catalog.btrim(p_purpose)
    where id = p_member_id and club_id = target_club_id;
  else
    update public.club_members
    set whatsapp_opt_out_at = now(), whatsapp_opt_out_source = coalesce(nullif(pg_catalog.btrim(p_source), ''), 'manual')
    where id = p_member_id and club_id = target_club_id;
  end if;
end;
$$;

revoke all on function public.record_whatsapp_consent(uuid, boolean, text, text) from public, anon;
grant execute on function public.record_whatsapp_consent(uuid, boolean, text, text) to authenticated;

create or replace function private.capture_whatsapp_consent_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.whatsapp_opt_in_at is not null and new.whatsapp_opt_in_source <> 'legacy_unverified' then
      insert into public.club_whatsapp_consent_events(club_id, member_id, action, source, purpose, recorded_by)
      values (new.club_id, new.id, 'opt_in', new.whatsapp_opt_in_source, new.whatsapp_opt_in_purpose, auth.uid());
    end if;
    return new;
  end if;

  if new.whatsapp_opt_in_at is distinct from old.whatsapp_opt_in_at
     and new.whatsapp_opt_in_at is not null
     and new.whatsapp_opt_in_source <> 'legacy_unverified' then
    insert into public.club_whatsapp_consent_events(club_id, member_id, action, source, purpose, recorded_by)
    values (new.club_id, new.id, 'opt_in', new.whatsapp_opt_in_source, new.whatsapp_opt_in_purpose, auth.uid());
  elsif new.whatsapp_opt_out_at is distinct from old.whatsapp_opt_out_at
        and new.whatsapp_opt_out_at is not null then
    insert into public.club_whatsapp_consent_events(club_id, member_id, action, source, purpose, recorded_by)
    values (new.club_id, new.id, 'opt_out', coalesce(new.whatsapp_opt_out_source, 'manual'), 'Cancelamento de mensagens WhatsApp', auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function private.capture_whatsapp_consent_event() from public, anon, authenticated;
create trigger club_members_capture_whatsapp_consent
  after insert or update of whatsapp_opt_in_at, whatsapp_opt_out_at, whatsapp_opt_in_source, whatsapp_opt_in_purpose
  on public.club_members for each row execute function private.capture_whatsapp_consent_event();

create or replace function private.enqueue_whatsapp_member_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  automation_row record;
begin
  for automation_row in
    select a.id from public.club_whatsapp_automations a
    where a.club_id = new.club_id and a.trigger_type = 'welcome' and a.enabled
  loop
    insert into public.club_whatsapp_automation_events(club_id, automation_id, member_id, event_key)
    values (new.club_id, automation_row.id, new.id, 'welcome:' || new.id::text)
    on conflict (automation_id, event_key) do nothing;
  end loop;
  return new;
end;
$$;

create or replace function private.enqueue_whatsapp_payment_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  automation_row record;
  due_member_id uuid;
begin
  select d.member_id into due_member_id
  from public.membership_dues d
  where d.id = new.membership_due_id and d.club_id = new.club_id;
  if due_member_id is null then return new; end if;

  for automation_row in
    select a.id from public.club_whatsapp_automations a
    where a.club_id = new.club_id and a.trigger_type = 'payment_confirmation' and a.enabled
  loop
    insert into public.club_whatsapp_automation_events(
      club_id, automation_id, member_id, membership_due_id, member_payment_id, event_key
    ) values (
      new.club_id, automation_row.id, due_member_id, new.membership_due_id, new.id,
      'payment:' || new.id::text
    ) on conflict (automation_id, event_key) do nothing;
  end loop;
  return new;
end;
$$;

revoke all on function private.enqueue_whatsapp_member_event() from public, anon, authenticated;
revoke all on function private.enqueue_whatsapp_payment_event() from public, anon, authenticated;
create trigger club_members_enqueue_whatsapp_welcome
  after insert on public.club_members for each row execute function private.enqueue_whatsapp_member_event();
create trigger member_payments_enqueue_whatsapp_confirmation
  after insert on public.member_payments for each row execute function private.enqueue_whatsapp_payment_event();

create or replace function public.configure_whatsapp_platform(
  p_club_id uuid,
  p_access_token text,
  p_phone_number_id text,
  p_waba_id text,
  p_verify_token text,
  p_app_secret text,
  p_project_url text,
  p_publishable_key text,
  p_dispatch_secret text,
  p_display_phone_number text,
  p_business_name text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret_prefix text := 'whatsapp_' || p_club_id::text || '_';
begin
  if p_access_token is null or pg_catalog.length(p_access_token) < 20 or pg_catalog.length(p_access_token) > 5000
     or p_phone_number_id is null or p_phone_number_id !~ '^[0-9]{5,30}$'
     or p_waba_id is null or p_waba_id !~ '^[0-9]{5,30}$'
     or p_verify_token is null or pg_catalog.length(p_verify_token) < 16 or pg_catalog.length(p_verify_token) > 512
     or p_app_secret is null or pg_catalog.length(p_app_secret) < 16 or pg_catalog.length(p_app_secret) > 512
     or p_project_url is null or p_project_url !~ '^https://[a-z0-9-]+[.]supabase[.]co$'
     or p_publishable_key is null or pg_catalog.length(p_publishable_key) < 20
     or p_dispatch_secret is null or pg_catalog.length(p_dispatch_secret) < 32 then
    raise exception 'A configuração WhatsApp não é válida.';
  end if;

  perform private.upsert_whatsapp_vault_secret(secret_prefix || 'access_token', p_access_token);
  perform private.upsert_whatsapp_vault_secret(secret_prefix || 'phone_number_id', p_phone_number_id);
  perform private.upsert_whatsapp_vault_secret(secret_prefix || 'waba_id', p_waba_id);
  perform private.upsert_whatsapp_vault_secret(secret_prefix || 'verify_token', p_verify_token);
  perform private.upsert_whatsapp_vault_secret(secret_prefix || 'app_secret', p_app_secret);
  perform private.upsert_whatsapp_vault_secret('whatsapp_project_url', p_project_url);
  perform private.upsert_whatsapp_vault_secret('whatsapp_publishable_key', p_publishable_key);
  perform private.upsert_whatsapp_vault_secret('whatsapp_dispatch_secret', p_dispatch_secret);

  insert into public.club_whatsapp_settings(
    club_id, phone_number_id, waba_id, display_phone_number, business_name,
    connected, last_verified_at, last_connection_error, updated_at
  ) values (
    p_club_id, p_phone_number_id, p_waba_id, p_display_phone_number, p_business_name,
    true, now(), null, now()
  ) on conflict (club_id) do update set
    phone_number_id = excluded.phone_number_id,
    waba_id = excluded.waba_id,
    display_phone_number = excluded.display_phone_number,
    business_name = excluded.business_name,
    connected = true,
    last_verified_at = now(),
    last_connection_error = null,
    updated_at = now();

  perform cron.schedule(
    'whatsapp-campaign-dispatch', '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_project_url') || '/functions/v1/whatsapp-automation',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_publishable_key'),
          'x-automation-key', (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_dispatch_secret')
        ),
        body := '{"action":"dispatch"}'::jsonb,
        timeout_milliseconds := 20000
      );
    $job$
  );
end;
$$;

create or replace function public.read_whatsapp_platform_config(p_club_id uuid)
returns table(access_token text, phone_number_id text, waba_id text, verify_token text, app_secret text, dispatch_secret text)
language sql
security definer
set search_path = ''
as $$
  select
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_access_token'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_phone_number_id'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_waba_id'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_verify_token'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_app_secret'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'whatsapp_dispatch_secret');
$$;

create or replace function public.whatsapp_platform_is_configured(p_club_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_whatsapp_settings s
    where s.club_id = p_club_id and s.connected and s.last_verified_at is not null
  ) and exists (
    select 1 from vault.decrypted_secrets s where s.name = 'whatsapp_' || p_club_id::text || '_access_token'
  );
$$;

create or replace function public.list_whatsapp_webhook_configs()
returns table(club_id uuid, waba_id text, verify_token text, app_secret text)
language sql
security definer
set search_path = ''
as $$
  select s.club_id, s.waba_id,
    (select d.decrypted_secret from vault.decrypted_secrets d where d.name = 'whatsapp_' || s.club_id::text || '_verify_token'),
    (select d.decrypted_secret from vault.decrypted_secrets d where d.name = 'whatsapp_' || s.club_id::text || '_app_secret')
  from public.club_whatsapp_settings s where s.connected;
$$;

revoke all on function public.configure_whatsapp_platform(uuid, text, text, text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.read_whatsapp_platform_config(uuid)
  from public, anon, authenticated;
revoke all on function public.whatsapp_platform_is_configured(uuid)
  from public, anon, authenticated;
revoke all on function public.list_whatsapp_webhook_configs()
  from public, anon, authenticated;
grant execute on function public.configure_whatsapp_platform(uuid, text, text, text, text, text, text, text, text, text, text)
  to service_role;
grant execute on function public.read_whatsapp_platform_config(uuid)
  to service_role;
grant execute on function public.whatsapp_platform_is_configured(uuid)
  to service_role;
grant execute on function public.list_whatsapp_webhook_configs()
  to service_role;

insert into public.whatsapp_templates(club_id, name, meta_name, language, category, body, status)
select c.id, seed.name, seed.meta_name, 'pt_PT', seed.category, seed.body, 'local'
from public.clubs c
cross join (values
  ('Quotas em atraso', 'quotas_em_atraso', 'utility', E'Olá, {{primeiro_nome}}!\n\nInformamos que tem quotas por regularizar no valor de {{valor_divida}} €.\n\nN.º de sócio: {{numero_socio}}\n\nAgradecemos o seu contributo e dedicação ao nosso clube.\n\nGrupo Desportivo de Gémeos'),
  ('Confirmação de pagamento', 'confirmacao_pagamento', 'utility', E'Olá, {{primeiro_nome}}!\n\nConfirmamos a receção do pagamento da sua quota referente ao ano de {{ano_quota}}.\n\nPagamento recebido em {{data_pagamento}}.\n\nObrigado por continuar a fazer parte da nossa história!\n\nGrupo Desportivo de Gémeos'),
  ('Aniversário', 'feliz_aniversario', 'marketing', E'Hoje é dia de celebrar!\n\nO Grupo Desportivo de Gémeos deseja-lhe um feliz aniversário, {{primeiro_nome}}!\n\nQue seja um dia repleto de felicidade e conquistas.'),
  ('Boas-vindas', 'boas_vindas', 'utility', E'Olá, {{primeiro_nome}}!\n\nÉ com enorme satisfação que lhe damos as boas-vindas à família do Grupo Desportivo de Gémeos.\n\nO seu número de sócio é {{numero_socio}}.\n\nJuntos continuamos a escrever a nossa história!'),
  ('Lembrete de quota', 'lembrete_quota', 'utility', E'Olá, {{primeiro_nome}}!\n\nLembramos que a quota do ano de {{ano_quota}} tem vencimento em {{data_vencimento}}.\n\nValor por regularizar: {{valor_divida}} €.\n\nGrupo Desportivo de Gémeos'),
  ('Quota em atraso mensal', 'quota_atraso_mensal', 'utility', E'Olá, {{primeiro_nome}}!\n\nA quota com vencimento em {{data_vencimento}} continua por regularizar. O saldo atual é {{valor_divida}} €.\n\nN.º de sócio: {{numero_socio}}\n\nGrupo Desportivo de Gémeos'),
  ('Renovação anual', 'renovacao_anual', 'utility', E'Olá, {{primeiro_nome}}!\n\nEstá a aproximar-se a data de renovação da sua inscrição de sócio: {{data_vencimento}}.\n\nObrigado por continuar a apoiar o Grupo Desportivo de Gémeos!')
) as seed(name, meta_name, category, body)
on conflict (club_id, meta_name, language) do nothing;

insert into public.club_whatsapp_automations(club_id, trigger_type, enabled, template_id, time_local, days_offset, frequency_days)
select c.id, seed.trigger_type, false, t.id, seed.time_local::time, seed.days_offset, seed.frequency_days
from public.clubs c
cross join (values
  ('welcome', 'boas_vindas', '09:00', 0, 30),
  ('birthday', 'feliz_aniversario', '09:00', 0, 30),
  ('payment_confirmation', 'confirmacao_pagamento', '09:00', 0, 30),
  ('due_before', 'lembrete_quota', '09:00', 7, 30),
  ('overdue_notice', 'quotas_em_atraso', '09:00', 1, 30),
  ('monthly_overdue', 'quota_atraso_mensal', '09:00', 30, 30),
  ('annual_renewal', 'renovacao_anual', '09:00', 30, 30)
) as seed(trigger_type, meta_name, time_local, days_offset, frequency_days)
join public.whatsapp_templates t on t.club_id = c.id and t.meta_name = seed.meta_name and t.language = 'pt_PT'
on conflict (club_id, trigger_type) do nothing;

create index if not exists club_whatsapp_automation_events_queue_idx
  on public.club_whatsapp_automation_events(status, created_at)
  where status = 'queued';
create index if not exists club_whatsapp_automation_enabled_idx
  on public.club_whatsapp_automations(club_id, enabled, trigger_type);
create index if not exists club_message_deliveries_history_idx
  on public.club_message_deliveries(club_id, created_at desc);
create index if not exists club_members_whatsapp_birthday_idx
  on public.club_members(club_id, date_of_birth) where date_of_birth is not null;
