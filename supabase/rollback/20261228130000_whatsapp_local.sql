-- Export the local WhatsApp history first if it must be retained.
begin;
drop function public.wa_local_worker_auth(uuid,text);
drop table private.wa_local_worker_keys;
drop function public.wa_local_record_consent(uuid,uuid,boolean,text,text);
drop function public.wa_local_worker(uuid,uuid,text,jsonb);
drop function public.wa_local_confirm(uuid);
drop function public.wa_local_preview(uuid,text,text,uuid[],text);
drop function public.wa_local_control_action(uuid,text,integer);
drop function public.wa_local_status(uuid);
drop table public.wa_local_jobs,public.wa_local_previews,public.wa_local_control;
drop function private.wa_local_consent(public.club_members);
drop function private.wa_local_phone(text);
drop table public.wa_local_consent_events;
drop trigger wa_local_guard_consent on public.club_members;
drop function private.wa_local_guard_consent();
alter table public.club_members drop column wa_web_consent_at, drop column wa_web_revoked_at,
 drop column wa_web_consent_source, drop column wa_web_consent_purpose, drop column wa_web_consent_phone;
commit;
