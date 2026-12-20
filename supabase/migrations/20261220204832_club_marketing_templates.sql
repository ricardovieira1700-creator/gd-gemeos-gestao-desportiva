create table public.club_marketing_templates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  file_path text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.club_marketing_templates enable row level security;
revoke all on public.club_marketing_templates from anon, authenticated;
grant select, insert, update, delete on public.club_marketing_templates to authenticated;
create policy marketing_templates_admin on public.club_marketing_templates for all to authenticated using (private.is_club_admin(club_id)) with check (private.is_club_admin(club_id));
create index club_marketing_templates_club_idx on public.club_marketing_templates(club_id, created_at desc);
