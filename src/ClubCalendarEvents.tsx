import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TeamCalendar, { type CalendarEvent } from "./TeamCalendar";
import { isUpcomingMatch } from "./domain/upcoming-matches";

type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type ClubEvent = CalendarEvent & { teamId: string; teamLabel: string };
type Training = { id: string; team_season_id: string; title: string; starts_at: string; ends_at: string | null; venue: string | null };
type Match = { id: string; team_season_id: string; opponent: string; is_home: boolean; kickoff_at: string; kickoff_time_confirmed: boolean; venue: string | null; status: string };

async function allRows<T>(client: SupabaseClient<any>, table: string, columns: string, ids: string[]): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).in("team_season_id", ids)
      .order("id").range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data ?? []) as T[]);
    if (!data || data.length < 500) return rows;
  }
}

export default function ClubCalendarEvents({ client, teams, revision, isClubWide, canTraining, canMatches, onOpen }: {
  client: SupabaseClient<any>; teams: Team[]; revision: number;
  isClubWide: boolean; canTraining: boolean; canMatches: boolean;
  onOpen: (teamId: string, event: CalendarEvent) => void;
}) {
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const teamKey = teams.map(t => t.id).sort().join(",");
  const activeFilter = filter === "all" || teams.some(t => t.id === filter) ? filter : "all";
  useEffect(() => {
    let live = true;
    const ids = teamKey.split(",").filter(Boolean);
    setLoading(true); setErrors([]); setEvents([]);
    if (!ids.length) { setLoading(false); return; }
    async function load() {
      try {
        const [trainingResult, matchResult] = await Promise.allSettled([
          canTraining ? allRows<Training>(client, "training_sessions", "id,team_season_id,title,starts_at,ends_at,venue", ids) : Promise.resolve([] as Training[]),
          canMatches ? allRows<Match>(client, "matches", "id,team_season_id,opponent,is_home,kickoff_at,kickoff_time_confirmed,venue,status", ids) : Promise.resolve([] as Match[]),
        ]);
        if (!live) return;
        const failed: string[] = [];
        if (trainingResult.status === "rejected") failed.push("treinos");
        if (matchResult.status === "rejected") failed.push("jogos");
        setErrors(failed);
        const trainings = trainingResult.status === "fulfilled" ? trainingResult.value : [];
        const matches = matchResult.status === "fulfilled" ? matchResult.value : [];
        const labels = new Map(teams.map(t => [t.id, (t.teams?.name ?? "Equipa") + " · " + (t.seasons?.name ?? "Época")]));
        setEvents([
          ...trainings.map(t => ({ id: t.id, teamId: t.team_season_id, teamLabel: labels.get(t.team_season_id) ?? "Equipa", kind: "training" as const, title: t.title, start: t.starts_at, end: t.ends_at, venue: t.venue })),
          ...matches.filter(m => isUpcomingMatch(m.kickoff_at, m.status)).map(m => ({ id: m.id, teamId: m.team_season_id, teamLabel: labels.get(m.team_season_id) ?? "Equipa", kind: "match" as const, title: m.is_home ? (labels.get(m.team_season_id) ?? "Equipa").split(" · ")[0] + " vs. " + m.opponent : m.opponent + " vs. " + (labels.get(m.team_season_id) ?? "Equipa").split(" · ")[0], start: m.kickoff_at, timeConfirmed: m.kickoff_time_confirmed, venue: m.venue })),
        ]);
      } catch { if (live) setErrors(["calendário"]); }
      finally { if (live) setLoading(false); }
    }
    void load();
    return () => { live = false; };
  }, [client, teamKey, revision, retry, canTraining, canMatches]);
  const visible = useMemo(() => events.filter(e => (activeFilter === "all" || e.teamId === activeFilter)
    && (e.kind === "training" ? canTraining : canMatches))
    .map(e => ({ ...e, title: e.kind === "training" ? e.teamLabel.split(" · ")[0] + " · " + e.title : e.title, detail: e.teamLabel })), [events, activeFilter, canTraining, canMatches]);
  return <div className="page-stack">
    <div className="calendar-team-select"><span>Filtrar por equipa e época</span>
      <select aria-label="Filtrar calendário" value={activeFilter} onChange={event => setFilter(event.target.value)}>
        <option value="all">{isClubWide ? "Todas as equipas do clube" : "Todas as equipas atribuídas"}</option>
        {teams.map(t => <option key={t.id} value={t.id}>{(t.teams?.name ?? "Equipa") + " · " + (t.seasons?.name ?? "Época")}</option>)}
      </select>
    </div>
    {loading ? <p className="muted" role="status">A carregar calendário…</p> : <>
      {errors.length > 0 && <div role="alert">Não foi possível carregar: {errors.join(", ")}. <button className="button button-secondary" onClick={() => setRetry(n => n+1)}>Tentar novamente</button></div>}
      <TeamCalendar events={visible} teamName={teams.find(t => t.id === activeFilter)
        ? (teams.find(t => t.id === activeFilter)?.teams?.name ?? "Equipa") + " · " + (teams.find(t => t.id === activeFilter)?.seasons?.name ?? "Época")
        : isClubWide ? "Calendário geral do clube" : "Calendário das equipas atribuídas"} canOpen={event => event.kind === "training" ? canTraining : canMatches}
        onOpen={event => { const match = visible.find(e => e.id === event.id && e.kind === event.kind); if (match) onOpen(match.teamId, event); }} />
    </>}
  </div>;
}
