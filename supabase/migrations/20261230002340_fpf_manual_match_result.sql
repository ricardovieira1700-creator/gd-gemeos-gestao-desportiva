-- Preserve the manually entered squad while recording the verified official result.
-- This fixture has a conflicting FPF substitution, so its timeline remains for review.
update public.matches m set home_score=2,away_score=1,status='finished',
  competition_id=c.id
from private.fpf_match_imports i
join public.club_competition_sources src on src.id=i.source_id
join public.competitions c on c.team_season_id=src.team_season_id and c.name='1º Divisão Distrital AF Braga'
where i.external_match_id='2692099' and src.provider='FPF' and src.official_competition_id='30441'
  and m.id='65d1ac06-53fd-4626-88d9-8873ee2097be' and m.team_season_id=src.team_season_id
  and m.is_home and m.home_score=0 and m.away_score=0
  and not exists(select 1 from public.match_events e where e.match_id=m.id)
  and (i.payload->>'homeScore')::int=2 and (i.payload->>'awayScore')::int=1;
update private.fpf_match_imports i set match_id=m.id,
 reason='Resultado oficial aplicado; convocatória manual preservada e uma substituição FPF por esclarecer.'
from public.matches m
where i.external_match_id='2692099' and m.id='65d1ac06-53fd-4626-88d9-8873ee2097be'
  and m.home_score=2 and m.away_score=1 and i.state='review';
