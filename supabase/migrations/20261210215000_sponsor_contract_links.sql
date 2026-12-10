alter table public.club_sponsors
  add column contract_document_id uuid references public.club_documents(id) on delete set null;

create index club_sponsors_contract_document_idx on public.club_sponsors(contract_document_id);

create or replace function private.ensure_sponsor_document_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.contract_document_id is not null and not exists (
    select 1 from public.club_documents d
    where d.id = new.contract_document_id and d.club_id = new.club_id
  ) then
    raise exception 'O contrato tem de pertencer ao mesmo arquivo do clube.';
  end if;
  return new;
end;
$$;
revoke all on function private.ensure_sponsor_document_scope() from public, anon, authenticated, service_role;
create trigger club_sponsors_contract_scope
before insert or update on public.club_sponsors
for each row execute function private.ensure_sponsor_document_scope();
