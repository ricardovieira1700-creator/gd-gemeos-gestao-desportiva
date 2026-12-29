import { useEffect, useMemo, useState } from "react";
import DashboardIcon from "./DashboardIcon";
import DashboardStandings from "./DashboardStandings";
import ClubPhotoGallery from "./ClubPhotoGallery";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUpcomingMatch } from "./domain/upcoming-matches";
import { TrainingRsvpManager } from "./TrainingRsvp";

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
  const [replyFilter, setReplyFilter] = useState<"confirmed" | "absent" | "maybe" | "pending" | null>(null);
  const [rsvpOpen, setRsvpOpen] = useState(false);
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
  return <div className="page-stack coach-dashboard">
    <section className="welcome-row">
      <img className="dashboard-field" src="/gd-clube-campo.jpg" alt="" aria-hidden="true" />
      <img className="dashboard-crest" src="/gd-gemeos-logo.png" alt="" aria-hidden="true" />
      <div><p className="eyebrow">Treinador · {teams.length === 1 ? teams[0].seasons?.name ?? "Época" : "Equipas atribuídas"}</p>
        <h1>Olá, {name.split(/\s+/)[0]}.</h1><p className="muted">O estado desportivo das tuas equipas num só lugar.</p></div>
      <button className="button button-secondary dashboard-refresh" disabled={loading} onClick={() => setRevision(v => v + 1)}><DashboardIcon name="refresh" /> Atualizar</button>
    </section>
    {(allowed("matches") || allowed("evolution")) && <DashboardStandings client={client} teams={teams} revision={revision} />}
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="center-inline"><span className="loader" /> A carregar painel…</div> : !teams.length ?
      <p className="muted">Ainda não tens equipas atribuídas. A direção pode associá-las à tua conta.</p> : <>
      <section className="stats-grid coach-stats">
        {allowed("training") && <article className="stat-card"><div className="stat-card-top">Próximo treino<span className="dashboard-icon"><DashboardIcon name="training" /></span></div><strong>{training ? new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "short" }).format(new Date(training.starts_at)) : "—"}</strong><small>{training ? teamName(training.team_season_id) + " · " + dateTime(training.starts_at) : "Sem treino marcado"}</small></article>}
        {allowed("matches") && <article className="stat-card"><div className="stat-card-top">Próximo jogo<span className="dashboard-icon"><DashboardIcon name="match" /></span></div><strong>{match ? new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "short" }).format(new Date(match.kickoff_at)) : "—"}</strong><small>{match ? "vs. " + match.opponent : "Sem jogo marcado"}</small></article>}
      </section>
      <div className="home-columns">
        <section className="panel next-event-panel dashboard-agenda">
          <div className="panel-heading"><div><p className="eyebrow">A seguir</p><h2>Agenda da equipa</h2></div>
            {(allowed("training") || allowed("matches")) && <button className="text-button" onClick={() => onNavigate("agenda")}>Ver calendário →</button>}</div>
          {training || match ? <div className="upcoming-list">
            {training && <button className="direction-row" onClick={() => onNavigate("treinos", training.team_season_id, training.id)}><span><b>{training.title}</b><small>Treino · {teamName(training.team_season_id)} · {dateTime(training.starts_at)} · {training.venue ?? "Local por definir"}</small></span><span>→</span></button>}
            {match && <button className="direction-row" onClick={() => onNavigate("jogos", match.team_season_id, match.id)}><span><b>vs. {match.opponent}</b><small>Jogo · {teamName(match.team_season_id)} · {match.kickoff_time_confirmed ? dateTime(match.kickoff_at) : new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "short" }).format(new Date(match.kickoff_at)) + " · Hora por confirmar"}</small></span><span>→</span></button>}
          </div> : <p className="muted">Sem compromissos marcados.</p>}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">Próximo treino</p><h2>Confirmações</h2></div></div>
          {training && replies ? <>
            <div className="coach-count-grid">
              {([["confirmed", "Confirmados"], ["absent", "Ausentes"], ["maybe", "Em dúvida"], ["pending", "Sem resposta"]] as const).map(([key, label]) =>
                <button className="coach-count" key={key} aria-pressed={replyFilter === key} onClick={() => setReplyFilter(current => current === key ? null : key)}><strong>{counts[key]}</strong><small>{label}</small></button>)}
            </div>
            {replyFilter && <div className="coach-reply-list">
              {replies.members.filter(m => (m.status ?? "pending") === replyFilter).map((m, index) => <p className="muted" key={`${m.name}-${index}`}>{m.name}{m.status === "absent" ? ` · ${m.absence_reason || "Sem motivo indicado"}` : ""}</p>)}
              {counts[replyFilter] === 0 && <p className="muted">Sem jogadores neste estado.</p>}
            </div>}
          </> : <p className="muted">{training ? "Ainda não há ligação de confirmação." : "Sem treino disponível para confirmar."}</p>}
          {training && <button className="text-button" onClick={() => setRsvpOpen(true)}>Gerir confirmações →</button>}
        </section>
      </div>
      {(training || match) && <section className="panel coach-mobile-actions">
        <div className="panel-heading"><div><p className="eyebrow">Ações rápidas</p><h2>Preparar a equipa</h2></div></div>
        <div className="coach-action-grid">
          {training && <button className="button button-primary" onClick={() => setRsvpOpen(true)}>Gerir presenças <span>→</span></button>}
          {match && <button className="button button-secondary" onClick={() => onNavigate("jogos", match.team_season_id, match.id)}>Abrir jogo e convocatória <span>→</span></button>}
        </div>
      </section>}
      <section className="panel coach-shortcuts">
        <div className="panel-heading"><div><p className="eyebrow">Acesso rápido</p><h2>As minhas tarefas</h2></div></div>
        <div className="coach-shortcut-grid">
          {allowed("training") && <button onClick={() => onNavigate("treinos")}><CoachIcon name="training" /><span>Treinos</span><b>→</b></button>}
          {allowed("matches") && <button onClick={() => onNavigate("jogos")}><CoachIcon name="match" /><span>Jogos e convocatórias</span><b>→</b></button>}
          {allowed("roster") && <button onClick={() => onNavigate("plantel")}><CoachIcon name="team" /><span>Plantel</span><b>→</b></button>}
          {(allowed("training") || allowed("matches")) && <button onClick={() => onNavigate("agenda")}><CoachIcon name="calendar" /><span>Calendário</span><b>→</b></button>}
        </div>
      </section>
    </>}
    <ClubPhotoGallery />
    {rsvpOpen && training && <TrainingRsvpManager client={client} sessionId={training.id} onClose={() => { setRsvpOpen(false); setRevision(value => value + 1); }} />}
  </div>;
}

function CoachIcon({ name }: { name: "training" | "match" | "team" | "calendar" }) {
  const paths = {
    training: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M3 12h4m10 0h4"/><circle cx="12" cy="12" r="3"/></>,
    match: <><circle cx="12" cy="12" r="9"/><path d="m12 8 4 3-1.5 4h-5L8 11l4-3Zm0 0V3m4 8 4.5-2m-6 6 3 4m-8-4-3 4M8 11 3.5 9"/></>,
    team: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 3h3"/></>,
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
