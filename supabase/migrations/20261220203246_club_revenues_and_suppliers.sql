create table public.club_suppliers (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  tax_number text check (tax_number is null or tax_number ~ '^[0-9]{9}$'),
  contact_name text, email text, phone text, notes text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.club_revenues (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 200),
  category text not null check (category in ('sponsorship','donation','subsidy','event','sales','other')),
  amount numeric(10,2) not null check (amount > 0),
  expected_on date not null,
  received_on date,
  payment_method text check (payment_method in ('cash','transfer','card','mbway','other')),
  reference text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (received_on is not null or payment_method is null)
);
alter table public.club_expenses add column supplier_id uuid references public.club_suppliers(id) on delete restrict;
create index club_suppliers_club_idx on public.club_suppliers(club_id, name);
create index club_revenues_club_date_idx on public.club_revenues(club_id, expected_on desc);
create index club_expenses_supplier_idx on public.club_expenses(supplier_id);
create function private.check_expense_supplier_scope() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.supplier_id is not null and not exists (select 1 from public.club_suppliers s where s.id = new.supplier_id and s.club_id = new.club_id) then
    raise exception 'O fornecedor tem de pertencer ao clube da despesa.';
  end if;
  return new;
end;
$$;
revoke all on function private.check_expense_supplier_scope() from public, anon, authenticated;
create trigger expense_supplier_scope before insert or update on public.club_expenses for each row execute function private.check_expense_supplier_scope();
alter table public.club_suppliers enable row level security;
alter table public.club_revenues enable row level security;
revoke all on public.club_suppliers, public.club_revenues from anon, authenticated;
grant select, insert, update, delete on public.club_suppliers, public.club_revenues to authenticated;
create policy suppliers_admin on public.club_suppliers for all to authenticated using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create policy revenues_admin on public.club_revenues for all to authenticated using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
