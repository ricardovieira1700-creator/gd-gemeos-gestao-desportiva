-- Refresh the configured FPF Série E from its public competition page.
-- Keep the previous classification when the page cannot be validated.
create table private.fpf_standings_sync (
  source_id uuid primary key references public.club_competition_sources(id) on delete cascade,
  request_id bigint,
  requested_at timestamptz,
  last_success_at timestamptz,
  last_error text
);
revoke all on private.fpf_standings_sync from public, anon, authenticated;

create policy competition_sources_staff_read on public.club_competition_sources
for select to authenticated using (
  private.can_access_team_season(team_season_id)
  and (private.staff_area_allowed('evolution') or private.staff_area_allowed('matches'))
);
create policy competition_standings_staff_read on public.club_competition_standings
for select to authenticated using (exists (
  select 1 from public.club_competition_sources s where s.id=source_id
    and private.can_access_team_season(s.team_season_id)
    and (private.staff_area_allowed('evolution') or private.staff_area_allowed('matches'))
));

create function private.fpf_decode_name(value text) returns text
language plpgsql immutable set search_path='' as $$
declare m text[];
begin
  for m in select regexp_matches(value, '&#([0-9]{1,6});', 'g') loop
    if m[1]::int between 1 and 1114111 and m[1]::int not between 55296 and 57343 then
      value := replace(value, '&#'||m[1]||';', chr(m[1]::int));
    end if;
  end loop;
  return btrim(replace(replace(replace(replace(replace(value,
    '&quot;', '"'), '&#39;', chr(39)), '&apos;', chr(39)), '&nbsp;', ' '), '&amp;', '&'));
end $$;
revoke all on function private.fpf_decode_name(text) from public, anon, authenticated;

create function private.refresh_fpf_standings() returns text
language plpgsql security definer set search_path='' as $$
declare
  s record; response record; section text; part text; cells text[];
  rows jsonb; item jsonb; positions int[]; names text[]; pos int; j int; v int; e int; d int;
  gf int; ga int; pts int; club text; req bigint; result text := 'Sem fontes configuradas';
begin
  for s in
    select cs.id from public.club_competition_sources cs
    where cs.provider='FPF' and cs.official_competition_id='30441'
      and cs.source_url='https://resultados.fpf.pt/Competition/Details?competitionId=30441&seasonId=106'
      and cs.competition_name='Campeonato Distrital 1.ª Divisão · Série E'
  loop
    insert into private.fpf_standings_sync(source_id) values(s.id) on conflict do nothing;
    select * into response from private.fpf_standings_sync where source_id=s.id for update;
    if response.request_id is not null then
      begin
        select * into response from net._http_response where id=response.request_id;
        if not found then
          update private.fpf_standings_sync set last_error='Resposta da FPF ainda indisponível' where source_id=s.id;
        elsif response.status_code<>200 or response.timed_out or response.content is null then
          update private.fpf_standings_sync set last_error='A FPF não respondeu com sucesso' where source_id=s.id;
        else
          if position('<span>SERIE &quot;E&quot;</span>' in response.content)=0 then
            raise exception 'Série E não encontrada';
          end if;
          section := split_part(response.content, '<span>SERIE &quot;E&quot;</span>', 2);
          section := split_part(section, '<div id="classificationMatchSection_', 2);
          section := split_part(section, '<div id="matches">', 1);
          if section='' then raise exception 'Classificação não encontrada'; end if;
          rows := '[]'::jsonb; positions := '{}'; names := '{}';
          for part in select unnest(regexp_split_to_array(section, '<div class="game classification[^"]*">')) offset 1 loop
            part := replace(replace(part,'<span>',''),'</span>','');
            cells := array(select btrim(m[1]) from regexp_matches(part, '<div class="col-md-[^"]*">([^<]*)</div>', 'g') m limit 9);
            if array_length(cells,1) is distinct from 9 or cells[1] !~ '^[0-9]+$'
               or exists(select 1 from unnest(cells[3:9]) c where c !~ '^[0-9]+$') then
              raise exception 'Linha de classificação inválida';
            end if;
            pos:=cells[1]::int; club:=private.fpf_decode_name(cells[2]);
            j:=cells[3]::int; v:=cells[4]::int; e:=cells[5]::int; d:=cells[6]::int;
            gf:=cells[7]::int; ga:=cells[8]::int; pts:=cells[9]::int;
            if pos not between 1 and 30 or pos=any(positions) or lower(club)=any(names)
              or length(club) not between 1 and 160 or j<>v+e+d then
              raise exception 'Classificação incoerente';
            end if;
            positions:=array_append(positions,pos); names:=array_append(names,lower(club));
            rows:=rows||jsonb_build_array(jsonb_build_object('position',pos,'team_name',club,'played',j,
              'wins',v,'draws',e,'losses',d,'goals_for',gf,'goals_against',ga,'points',pts));
          end loop;
          if jsonb_array_length(rows) not between 10 and 30 or not ('g.d. gemeos'=any(names))
             or (select max(x) from unnest(positions) x)<>jsonb_array_length(rows) then
            raise exception 'Classificação incompleta';
          end if;
          for item in select value from jsonb_array_elements(rows) loop
            insert into public.club_competition_standings(source_id,team_name,position,played,wins,draws,losses,goals_for,goals_against,points,updated_at)
            values(s.id,item->>'team_name',(item->>'position')::int,(item->>'played')::int,
              (item->>'wins')::int,(item->>'draws')::int,(item->>'losses')::int,
              (item->>'goals_for')::int,(item->>'goals_against')::int,(item->>'points')::int,now())
            on conflict(source_id,team_name) do update set position=excluded.position,played=excluded.played,
              wins=excluded.wins,draws=excluded.draws,losses=excluded.losses,goals_for=excluded.goals_for,
              goals_against=excluded.goals_against,points=excluded.points,updated_at=now();
          end loop;
          delete from public.club_competition_standings where source_id=s.id and not (lower(team_name)=any(names));
          update public.club_competition_sources set last_imported_at=now() where id=s.id;
          update private.fpf_standings_sync set last_success_at=now(),last_error=null where source_id=s.id;
          result:='Classificação atualizada';
        end if;
      exception when others then
        update private.fpf_standings_sync set last_error=left(sqlerrm,250) where source_id=s.id;
        result:='Classificação anterior preservada';
      end;
    end if;
    req:=net.http_get(url:='https://centroderesultados-as-prd.azurewebsites.net/Competition/Details?competitionId=30441&seasonId=106',
      timeout_milliseconds:=25000);
    update private.fpf_standings_sync set request_id=req,requested_at=now() where source_id=s.id;
  end loop;
  return result;
end $$;
revoke all on function private.refresh_fpf_standings() from public, anon, authenticated;
select cron.schedule('gd-gemeos-fpf-standings', '*/15 * * * *', 'select private.refresh_fpf_standings()');
