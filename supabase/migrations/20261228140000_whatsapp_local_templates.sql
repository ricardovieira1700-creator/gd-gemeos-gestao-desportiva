create table public.wa_local_templates (
 id uuid primary key default gen_random_uuid(),
 club_id uuid not null references public.clubs(id) on delete restrict,
 name text not null check (length(btrim(name)) between 1 and 80),
 body text not null check (length(btrim(body)) between 1 and 2000 and
  position('{' in replace(body,'{nome}',''))=0 and position('}' in replace(body,'{nome}',''))=0),
 created_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now()
);
create index wa_local_templates_club on public.wa_local_templates(club_id);
alter table public.wa_local_templates enable row level security;
revoke all on public.wa_local_templates from public,anon,authenticated,service_role;
grant select on public.wa_local_templates to authenticated;
create policy wa_local_templates_read on public.wa_local_templates for select to authenticated
 using (private.can_manage_club_finance(club_id));

create function public.wa_local_template_save(p_club uuid,p_id uuid,p_name text,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 80 or p_body is null
  or length(btrim(p_body)) not between 1 and 2000 or position('{' in replace(p_body,'{nome}',''))>0
  or position('}' in replace(p_body,'{nome}',''))>0 then raise exception 'Nome ou mensagem inválidos.'; end if;
 if p_id is null then
  insert into public.wa_local_templates(club_id,name,body,created_by)
   values(p_club,btrim(p_name),btrim(p_body),auth.uid()) returning id into result;
 else
  update public.wa_local_templates set name=btrim(p_name),body=btrim(p_body),updated_at=now()
   where id=p_id and club_id=p_club returning id into result;
  if result is null then raise exception 'Modelo não encontrado.'; end if;
 end if;
 return result;
end; $$;
create function public.wa_local_template_delete(p_club uuid,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_club_finance(p_club) then raise exception 'Sem acesso.' using errcode='42501'; end if;
 delete from public.wa_local_templates where id=p_id and club_id=p_club;
 if not found then raise exception 'Modelo não encontrado.'; end if;
 return true;
end; $$;
revoke all on function public.wa_local_template_save(uuid,uuid,text,text),public.wa_local_template_delete(uuid,uuid) from public,anon;
grant execute on function public.wa_local_template_save(uuid,uuid,text,text),public.wa_local_template_delete(uuid,uuid) to authenticated;
