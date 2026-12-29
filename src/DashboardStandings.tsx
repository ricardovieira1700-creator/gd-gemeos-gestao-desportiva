import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type Source = { id: string; team_season_id: string; competition_name: string; provider: string; source_url: string | null; last_imported_at: string | null; official_competition_id: string | null };
type Row = { source_id: string; team_name: string; position: number; played: number; wins: number; draws: number; losses: number; goals_for: number; goals_against: number; points: number };

export default function DashboardStandings({ client, teams, revision }: {
  client: SupabaseClient<any>; teams: Team[]; revision: number;
}) {
  const [data, setData] = useState<{ sources: Source[]; rows: Row[] } | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const teamKey = teams.map(t => t.id).sort().join(",");
  useEffect(() => {
    const timer = window.setInterval(() => setTick(n => n + 1), 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    setError(false); setData(null);
    async function load() {
      const ids = teamKey.split(",").filter(Boolean);
      if (!ids.length) { if (active) setData({ sources: [], rows: [] }); return; }
      const sources: Source[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data: result, error: failure } = await client.from("club_competition_sources")
          .select("id,team_season_id,competition_name,provider,source_url,last_imported_at,official_competition_id")
          .in("team_season_id", ids.slice(i, i + 100)).order("competition_name").limit(500);
        if (failure) throw failure;
        sources.push(...(result ?? []) as Source[]);
      }
      const rows: Row[] = [];
      for (const source of sources) {
        const { data: result, error: failure } = await client.from("club_competition_standings")
          .select("source_id,team_name,position,played,wins,draws,losses,goals_for,goals_against,points")
          .eq("source_id", source.id).order("position").limit(100);
        if (failure) throw failure;
        rows.push(...(result ?? []) as Row[]);
      }
      if (active) setData({ sources, rows });
    }
    void load().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [client, teamKey, revision, tick]);
  if (error) return <p className="notice-banner" role="status">Não foi possível carregar a classificação. <button className="text-button" onClick={() => setTick(n => n + 1)}>Tentar novamente</button></p>;
  if (!data || !data.sources.length) return null;
  return <section className="panel dashboard-standings" aria-label="Classificações">
    <div className="standings-heading"><h2>Classificação</h2><span>{data.sources.length} {data.sources.length === 1 ? "competição" : "competições"}</span></div>
    {data.sources.map(source => {
      const team = teams.find(t => t.id === source.team_season_id);
      const rows = data.rows.filter(r => r.source_id === source.id);
      // The FPF Série E source is configured for the Sénior team.
      const clubRow = source.official_competition_id === "30441" && source.competition_name.includes("Série E")
        ? rows.find(r => r.team_name === "G.D. Gemeos") : undefined;
      const date = source.last_imported_at ? new Date(source.last_imported_at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" }) : null;
      return <details className="dashboard-standings-source" key={source.id}>
        <summary>
          <span className="standings-summary-title">
            <strong>{team?.teams?.name ?? "Equipa"}</strong>
            <small>{source.competition_name}</small>
          </span>
          {clubRow && <span className="standings-summary-numbers">
            <span><b>{clubRow.position}.º</b><small>Posição</small></span>
            <span><b>{clubRow.points}</b><small>Pontos</small></span>
          </span>}
          <span className="standings-toggle" aria-hidden="true">⌄</span>
        </summary>
        <div className="standings-detail">
          <div className="standings-detail-meta">
            <span>{source.provider}{date ? " · Atualizado em " + date : ""}</span>
            {source.source_url && /^https?:\/\//i.test(source.source_url) && <a className="text-button" href={source.source_url} target="_blank" rel="noreferrer">Fonte oficial ↗</a>}
          </div>
          {rows.length ? <div className="table-scroll"><table className="evolution-table">
            <thead><tr>{["Pos.", "Clube", "J", "V", "E", "D", "GM", "GS", "Pts"].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.team_name} className={row === clubRow ? "team-stats-linked" : ""}>
              <td>{row.position}</td><td>{row.team_name}</td><td>{row.played}</td><td>{row.wins}</td><td>{row.draws}</td><td>{row.losses}</td><td>{row.goals_for}</td><td>{row.goals_against}</td><td><strong>{row.points}</strong></td>
            </tr>)}</tbody>
          </table></div> : <p className="muted">Sem classificação disponível.</p>}
        </div>
      </details>;
    })}
  </section>;
}
