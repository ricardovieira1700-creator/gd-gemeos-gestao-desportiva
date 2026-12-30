-- Associate imported matches with the existing senior league, without changing manual matches.
update public.matches m set competition_id=c.id
from private.fpf_match_imports i
join public.club_competition_sources s on s.id=i.source_id
join public.competitions c on c.team_season_id=s.team_season_id and c.name='1º Divisão Distrital AF Braga'
where i.state='imported' and i.match_id=m.id and m.competition_id is null
  and m.team_season_id=s.team_season_id and s.provider='FPF' and s.official_competition_id='30441';

-- Future imports use the same competition. The ledger is written in the import transaction.
create function private.link_fpf_match_competition() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if new.state<>'imported' or new.match_id is null then return new; end if;
 select c.id into target from public.club_competition_sources s
 join public.competitions c on c.team_season_id=s.team_season_id and c.name='1º Divisão Distrital AF Braga'
 where s.id=new.source_id and s.provider='FPF' and s.official_competition_id='30441';
 if target is not null then
   update public.matches set competition_id=target where id=new.match_id and competition_id is null;
 end if;
 return new;
end $$;
revoke all on function private.link_fpf_match_competition() from public,anon,authenticated;
create trigger fpf_link_competition after insert or update of state,match_id on private.fpf_match_imports
for each row execute function private.link_fpf_match_competition();
