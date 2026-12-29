-- Link only unique, accent-insensitive direct name matches verified against the senior roster.
-- Ambiguous identities require a club confirmation.
with confirmed(external_id, source_name, app_name) as (values
  ('4683364','Fabio Neves','Fábio Neves'),
  ('4758460','Tiago Machado','Tiago Machado'),
  ('4773511','Samuel Chilulo','Samuel Chilulo'),
  ('4692624','Agustin Gonzalez','Agustin Gonzalez'),
  ('4683541','Luis Oliveira','Luís Oliveira'),
  ('4683531','Vitor Oliveira','Vítor Oliveira'),
  ('4683378','Jose Mendes','José Mendes'),
  ('4683380','Pedro Faria','Pedro Faria'),
  ('4683358','Jose Pereira','José Pereira'),
  ('4923259','Rodrigo Miranda','Rodrigo Miranda'),
  ('4683351','Filipe Pereira','Filipe Pereira'),
  ('4683349','Mario Braz','Mário Braz'),
  ('4683353','Bruno Lima','Bruno Lima'),
  ('4811427','António Ferreira','António Ferreira'),
  ('4683538','Martim Machado','Martim Machado'),
  ('4683473','Angelo Faria','Ângelo Faria'),
  ('4683523','Matheus Jesus','Matheus Jesus'),
  ('4943023','Rui Silva','Rui Silva')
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
select 'fpf',external_id,id,source_name from matches where candidates=1
on conflict (source,external_player_id,registration_id) do nothing;
