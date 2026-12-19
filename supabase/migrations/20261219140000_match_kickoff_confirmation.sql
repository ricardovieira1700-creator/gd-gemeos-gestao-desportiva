alter table public.matches
  add column if not exists kickoff_time_confirmed boolean not null default true;
comment on column public.matches.kickoff_time_confirmed is
  'False when only the match date is known. The stored timestamp is a date placeholder.';

with fixtures as (
select ts.id as team_id, f.* from public.team_seasons ts join public.teams t on t.id=ts.team_id join public.seasons s on s.id=ts.season_id cross join (values
('2026-10-25'::date,'ACRFC Tagilde',true),
('2027-03-07'::date,'ACRFC Tagilde',false),
('2026-11-08'::date,'UD Polvoreira',false),
('2027-03-14'::date,'UD Polvoreira',true),
('2026-11-15'::date,'GD Longos',true),
('2027-03-21'::date,'GD Longos',false),
('2026-11-22'::date,'GCD Águias Negras Tabuadelo',false),
('2027-04-04'::date,'GCD Águias Negras Tabuadelo',true),
('2026-11-28'::date,'GD União Torcatense B',true),
('2027-04-11'::date,'GD União Torcatense B',false),
('2026-12-06'::date,'CCR Infias',false),
('2027-04-18'::date,'CCR Infias',true),
('2026-12-13'::date,'ADCR Santa Cristina',true),
('2027-04-25'::date,'ADCR Santa Cristina',false),
('2026-12-20'::date,'GD Souto Gondomar',false),
('2027-05-02'::date,'GD Souto Gondomar',true),
('2027-01-10'::date,'CCR Montesinhos',true),
('2027-05-09'::date,'CCR Montesinhos',false),
('2027-01-17'::date,'AC Gonça',false),
('2027-05-16'::date,'AC Gonça',true),
('2027-01-24'::date,'GD Panteras Matamá',true),
('2027-05-23'::date,'GD Panteras Matamá',false),
('2027-02-07'::date,'Arões SC',false),
('2027-05-27'::date,'Arões SC',true),
('2027-02-14'::date,'CA Castelões',true),
('2027-05-30'::date,'CA Castelões',false),
('2027-02-21'::date,'GDR Os Amigos Urgeses',false),
('2027-06-06'::date,'GDR Os Amigos Urgeses',true)
) as f(match_date,opponent,home) where s.name='2026/2027' and (lower(t.category) in ('sénior','senior','seniores','séniores') or lower(t.name) in ('sénior','senior'))
union all
select ts.id as team_id, f.* from public.team_seasons ts join public.teams t on t.id=ts.team_id join public.seasons s on s.id=ts.season_id cross join (values
('2026-10-18'::date,'CD Ponte',true),
('2027-02-21'::date,'CD Ponte',false),
('2026-10-25'::date,'OFC Antime',false),
('2027-02-28'::date,'OFC Antime',true),
('2026-11-08'::date,'Santiago Mascotelos FC',true),
('2027-03-07'::date,'Santiago Mascotelos FC',false),
('2026-11-15'::date,'Arões SC',false),
('2027-03-14'::date,'Arões SC',true),
('2026-11-22'::date,'CCD Santa Eulália B',true),
('2027-03-21'::date,'CCD Santa Eulália B',false),
('2026-11-29'::date,'ACD Ases Sta. Eufémia',false),
('2027-03-27'::date,'ACD Ases Sta. Eufémia',true),
('2026-12-13'::date,'UD Polvoreira',false),
('2027-04-04'::date,'UD Polvoreira',true),
('2026-12-20'::date,'GD União Torcatense',true),
('2027-04-11'::date,'GD União Torcatense',false),
('2027-01-10'::date,'GD Porto Ave',false),
('2027-04-18'::date,'GD Porto Ave',true),
('2027-01-17'::date,'AD São Paio SC',true),
('2027-04-25'::date,'AD São Paio SC',false),
('2027-01-24'::date,'GD Panteras Matamá',false),
('2027-05-02'::date,'GD Panteras Matamá',true),
('2027-02-07'::date,'GD Vasco Gama',true),
('2027-05-09'::date,'GD Vasco Gama',false),
('2027-02-14'::date,'Desp. Arco Baúlhe',false),
('2027-05-16'::date,'Desp. Arco Baúlhe',true)
) as f(match_date,opponent,home) where s.name='2026/2027' and (lower(t.category) = 'juvenis' or lower(t.name) like '%sub17%' or lower(t.name) like '%sub-17%')
)
insert into public.matches (team_season_id,opponent,is_home,kickoff_at,kickoff_time_confirmed)
select team_id,opponent,home,(match_date + time '12:00') at time zone 'Europe/Lisbon',false from fixtures f
where not exists (select 1 from public.matches m where m.team_season_id=f.team_id and (m.kickoff_at at time zone 'Europe/Lisbon')::date=f.match_date and lower(m.opponent)=lower(f.opponent));
