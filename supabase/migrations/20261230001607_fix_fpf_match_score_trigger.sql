-- Restore the score trigger's reference to the private implementation.
create or replace function private.match_event_score_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.match_id is distinct from new.match_id then
    perform private.recalculate_match_score(old.match_id);
  end if;
  perform private.recalculate_match_score(case when tg_op='DELETE' then old.match_id else new.match_id end);
  return null;
end $$;
revoke all on function private.match_event_score_trigger() from public,anon,authenticated;
