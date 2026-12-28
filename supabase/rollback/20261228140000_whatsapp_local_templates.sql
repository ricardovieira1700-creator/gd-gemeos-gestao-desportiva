-- Export custom templates first if they must be retained.
begin;
drop function public.wa_local_template_delete(uuid,uuid),public.wa_local_template_save(uuid,uuid,text,text);
drop table public.wa_local_templates;
commit;
