drop view if exists public.athlete_schedule;

drop policy if exists event_availability_athlete_insert on public.event_availability;
drop policy if exists event_availability_athlete_read on public.event_availability;
drop policy if exists event_availability_athlete_update on public.event_availability;
drop function if exists private.athlete_owns_registration(uuid);

drop trigger if exists profile_athlete_scope on public.profiles;
drop function if exists private.ensure_profile_athlete_scope();
alter table public.profiles drop column if exists athlete_id;

alter table public.profiles
  add constraint profiles_staff_roles_only
  check (role::text in ('admin', 'coach'));

alter table public.event_availability drop column if exists response_source;
