import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUpcomingMatch } from "./domain/upcoming-matches";

type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type Training = { id: string; team_season_id: string; title: string; starts_at: string; venue: string | null };
type Match = { id: string; team_season_id: string; opponent: string; kickoff_at: string; kickoff_time_confirmed: boolean; status: string; venue: string | null };
type Reply = { members: { status: "confirmed" | "absent" | "maybe" | null; absence_reason?: string | null; name: string }[] };
type Destination = "plantel" | "agenda" | "treinos" | "jogos";
const dateTime = (value: string) => new Intl.DateTimeFormat("pt-PT", {
  timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
}).format(new Date(value));

export default function CoachDashboard({ client, name, teams, areas, onNavigate }: {
  client: SupabaseClient<any>; name: string; teams: Team[]; areas: string[];
  onNavigate: (destination: Destination, teamId?: string, eventId?: string) => void;
}) {
  const [training, setTraining] = useState<Training | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [replies, setReplies] = useState<Reply | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const teamKey = teams.map(t => t.id).sort().join(",");
  const areaKey = [...areas].sort().join(",");
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true); setError(""); setReplies(null); setTraining(null); setMatch(null);
      const ids = teamKey.split(",").filter(Boolean);
      const permissions = areaKey.split(",");
      if (!ids.length) { setLoading(false); return; }
      const now = new Date();
      const start = new Date(now.getTime() - 24 * 3600000).toISOString();
      const results = await Promise.allSettled([
        permissions.includes("training") ? client.from("training_sessions")
          .select("id,team_season_id,title,starts_at,venue").in("team_season_id", ids)
          .gte("starts_at", now.toISOString()).order("starts_at").limit(1) : Promise.resolve({ data: [], error: null }),
        permissions.includes("matches") ? client.from("matches")
          .select("id,team_season_id,opponent,kickoff_at,kickoff_time_confirmed,status,venue")
          .in("team_season_id", ids).gte("kickoff_at", start).neq("status", "finished")
          .order("kickoff_at").limit(100) : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      const read = <T,>(index: number): T[] => {
        const result = results[index];
        if (result.status === "rejected" || result.value.error) return [];
        return (result.value.data ?? []) as T[];
      };
      if (results.some(r => r.status === "rejected" || r.value.error)) setError("Alguns dados não foram carregados. Tenta atualizar.");
      const next = read<Training>(0)[0] ?? null;
      setTraining(next);
      setMatch(read<Match>(1).find(m => isUpcomingMatch(m.kickoff_at, m.status)) ?? null);
      if (next) {
        const response = await client.rpc("training_rsvp_admin", { p_session: next.id });
        if (!active) return;
        if (response.error) setError("Não foi possível carregar as confirmações.");
        else setReplies(response.data as Reply | null);
      }
      setLoading(false);
    }
    void load().catch(() => { if (active) { setError("Não foi possível carregar o painel."); setLoading(false); } });
    return () => { active = false; };
  }, [client, teamKey, areaKey, revision]);
  const counts = useMemo(() => ({
    confirmed: replies?.members.filter(m => m.status === "confirmed").length ?? 0,
    absent: replies?.members.filter(m => m.status === "absent").length ?? 0,
    maybe: replies?.members.filter(m => m.status === "maybe").length ?? 0,
    pending: replies?.members.filter(m => m.status === null).length ?? 0,
  }), [replies]);
  const teamName = (id: string) => teams.find(t => t.id === id)?.teams?.name ?? "Equipa";
  const allowed = (area: string) => areas.includes(area);
  return <div className="coach-dashboard">
    <section className="coach-hero">
      <div className="coach-hero-copy">
        <p className="coach-kicker"><span className="coach-live-dot" /> Área do treinador</p>
        <h1>Olá, {name.split(/\s+/)[0]}.</h1>
        <p>O teu espaço de trabalho para a equipa.</p>
      </div>
      <button className="coach-refresh" disabled={loading} onClick={() => setRevision(v => v + 1)}><CoachIcon name="refresh" /> Atualizar</button>
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="center-inline"><span className="loader" /> A carregar painel…</div> : !teams.length ?
      <div className="coach-empty-note">Ainda não tens equipas atribuídas. A direção pode associá-las à tua conta.</div> : <>
      <div className="coach-section-heading"><div><p className="coach-kicker">Agenda</p><h2>Próximos compromissos</h2></div>
        {(allowed("training") || allowed("matches")) && <button className="coach-link" onClick={() => onNavigate("agenda")}>Ver calendário <span>→</span></button>}
      </div>
      <div className="coach-next-grid">
        {allowed("training") && <section className="coach-tile">
          <div className="coach-tile-top"><span className="coach-icon"><CoachIcon name="training" /></span><span className="coach-tag">Treino</span></div>
          <h3>Próximo treino</h3>
          {training ? <><strong>{training.title}</strong><p>{teamName(training.team_season_id)} · {dateTime(training.starts_at)}</p><p className="coach-muted">{training.venue ?? "Local por definir"}</p></>
            : <p className="coach-muted">Ainda não há treinos marcados.</p>}
          <button className="coach-tile-action" onClick={() => onNavigate("treinos", training?.team_season_id, training?.id)}>{training ? "Abrir treino" : "Planear treino"} <span>→</span></button>
        </section>}
        {allowed("matches") && <section className="coach-tile">
          <div className="coach-tile-top"><span className="coach-icon"><CoachIcon name="match" /></span><span className="coach-tag">Jogo</span></div>
          <h3>Próximo jogo</h3>
          {match ? <><strong>vs. {match.opponent}</strong><p>{teamName(match.team_season_id)} · {match.kickoff_time_confirmed ? dateTime(match.kickoff_at) : new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "short" }).format(new Date(match.kickoff_at)) + " · Hora por confirmar"}</p><p className="coach-muted">{match.venue ?? "Local por definir"}</p></>
            : <p className="coach-muted">Ainda não há jogos marcados.</p>}
          <button className="coach-tile-action" onClick={() => onNavigate("jogos", match?.team_season_id, match?.id)}>{match ? "Abrir jogo" : "Ver jogos"} <span>→</span></button>
        </section>}
      </div>
      {training && <section className="coach-tile coach-confirmations">
        <div className="coach-section-heading"><div><p className="coach-kicker">Próximo treino · {teamName(training.team_season_id)}</p><h2>Confirmações</h2></div>
          <button className="coach-link" onClick={() => onNavigate("treinos", training.team_season_id, training.id)}>Gerir <span>→</span></button></div>
        {replies ? <>
          <div className="coach-count-grid">
            {[["Confirmados", counts.confirmed], ["Ausentes", counts.absent], ["Em dúvida", counts.maybe], ["Sem resposta", counts.pending]].map(([label, total]) =>
              <div className="coach-count" key={label}><strong>{total}</strong><small>{label}</small></div>)}
          </div>
          {replies.members.filter(m => m.status === "absent").map(m => <p className="coach-muted" key={m.name}>{m.name} · {m.absence_reason || "Sem motivo indicado"}</p>)}
        </> : <p className="coach-muted">Ainda não foi criada uma ligação de confirmação para este treino.</p>}
      </section>}
      <section className="coach-shortcuts"><div className="coach-section-heading"><div><p className="coach-kicker">Navegação</p><h2>Atalhos rápidos</h2></div></div>
        <div className="coach-shortcut-grid">
          {allowed("training") && <button onClick={() => onNavigate("treinos")}><CoachIcon name="training" /><span>Treinos</span><b>↗</b></button>}
          {allowed("matches") && <button onClick={() => onNavigate("jogos")}><CoachIcon name="match" /><span>Jogos e convocatórias</span><b>↗</b></button>}
          {allowed("roster") && <button onClick={() => onNavigate("plantel")}><CoachIcon name="team" /><span>Plantel</span><b>↗</b></button>}
          {(allowed("training") || allowed("matches")) && <button onClick={() => onNavigate("agenda")}><CoachIcon name="calendar" /><span>Calendário</span><b>↗</b></button>}
        </div>
      </section>
    </>}
  </div>;
}

function CoachIcon({ name }: { name: "training" | "match" | "team" | "calendar" | "refresh" }) {
  const paths = {
    training: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M3 12h4m10 0h4"/><circle cx="12" cy="12" r="3"/></>,
    match: <><circle cx="12" cy="12" r="9"/><path d="m12 8 4 3-1.5 4h-5L8 11l4-3Zm0 0V3m4 8 4.5-2m-6 6 3 4m-8-4-3 4M8 11 3.5 9"/></>,
    team: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 3h3"/></>,
    refresh: <><path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/></>,
  };
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
