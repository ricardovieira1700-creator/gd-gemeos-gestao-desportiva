-- Identities explicitly confirmed by the club.
with confirmed(external_id, source_name, app_name) as (values
  ('4912168','António Ribeiro','Ricas'),
  ('4683377','Filipe Oliveira','Tiago Mendes'),
  ('4683354','Rui Barbosa','Saga'),
  ('4683527','César Silva','Léo Silva'),
  ('4907926','Matheus Campos','Matheuzinho')
), matches as (
  select c.external_id,c.source_name,r.id,
    count(*) over (partition by c.external_id) as candidates
  from confirmed c
  join public.athletes a on a.full_name=c.app_name
  join public.registrations r on r.athlete_id=a.id
  join public.team_seasons ts on ts.id=r.team_season_id
  join public.teams t on t.id=ts.team_id
  join public.clubs cl on cl.id=t.club_id and cl.id=a.club_id
  join public.seasons s on s.id=ts.season_id
  where cl.name='GD Gémeos' and t.category='Sénior' and s.name='2026/2027'
)
insert into private.fpf_player_identity_links(source,external_player_id,registration_id,source_name)
select 'fpf',external_id,id,source_name from matches m where candidates=1
and not exists (select 1 from private.fpf_player_identity_links l
 where l.source='fpf' and l.external_player_id=m.external_id and l.registration_id<>m.id)
on conflict (source,external_player_id,registration_id) do nothing;
