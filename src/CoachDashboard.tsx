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
  return <div className="page-stack coach-dashboard">
    <section className="welcome-row">
      <div><p className="eyebrow">Área do treinador</p><h1>Olá, {name.split(/\s+/)[0]}.</h1><p className="muted">O ponto de situação das tuas equipas.</p></div>
      <button className="button button-secondary" disabled={loading} onClick={() => setRevision(v => v + 1)}>Atualizar</button>
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="center-inline"><span className="loader" />A carregar painel…</div> : !teams.length ?
      <p className="muted">Ainda não tens equipas atribuídas. A direção pode associá-las à tua conta.</p> : <>
      <div className="coach-next-grid">
        {allowed("training") && <section className="panel coach-event-card">
          <p className="eyebrow">A seguir</p><h2>Próximo treino</h2>
          {training ? <><strong>{training.title}</strong><p>{teamName(training.team_season_id)} · {dateTime(training.starts_at)}</p><p className="muted">{training.venue ?? "Local por definir"}</p>
            <button className="button button-primary" onClick={() => onNavigate("treinos", training.team_season_id, training.id)}>Abrir treino</button></>
            : <><p className="muted">Sem treino futuro marcado.</p><button className="button button-secondary" onClick={() => onNavigate("treinos")}>Ir para treinos</button></>}
        </section>}
        {allowed("matches") && <section className="panel coach-event-card">
          <p className="eyebrow">Competição</p><h2>Próximo jogo</h2>
          {match ? <><strong>vs. {match.opponent}</strong><p>{teamName(match.team_season_id)} · {match.kickoff_time_confirmed ? dateTime(match.kickoff_at) : new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "short" }).format(new Date(match.kickoff_at)) + " · Hora por confirmar"}</p><p className="muted">{match.venue ?? "Local por definir"}</p>
            <button className="button button-primary" onClick={() => onNavigate("jogos", match.team_season_id, match.id)}>Abrir jogo</button></>
            : <><p className="muted">Sem jogo futuro marcado.</p><button className="button button-secondary" onClick={() => onNavigate("jogos")}>Ir para jogos</button></>}
        </section>}
      </div>
      {training && <section className="panel coach-event-card"><p className="eyebrow">Próximo treino · {teamName(training.team_season_id)}</p><h2>Confirmações de presença</h2>
        {replies ? <>
          <div className="rsvp-counts">
            {[["Confirmados", counts.confirmed], ["Ausentes", counts.absent], ["Em dúvida", counts.maybe], ["Sem resposta", counts.pending]].map(([label, total]) =>
              <div className="coach-count" key={label}><strong>{total}</strong><small>{label}</small></div>)}
          </div>
          {replies.members.filter(m => m.status === "absent").map(m => <p className="muted" key={m.name}>{m.name} · {m.absence_reason || "Sem motivo indicado"}</p>)}
        </> : <p className="muted">Ainda não foi criada uma ligação de confirmação para este treino.</p>}
        <button className="button button-secondary" onClick={() => onNavigate("treinos", training.team_season_id, training.id)}>Gerir confirmações</button>
      </section>}
      <section className="panel coach-event-card"><p className="eyebrow">Acesso rápido</p><h2>As minhas tarefas</h2>
        <div className="rsvp-actions">
          {allowed("training") && <button className="button button-secondary" onClick={() => onNavigate("treinos")}>Treinos</button>}
          {allowed("matches") && <button className="button button-secondary" onClick={() => onNavigate("jogos")}>Convocatórias e jogos</button>}
          {allowed("roster") && <button className="button button-secondary" onClick={() => onNavigate("plantel")}>Plantel</button>}
          {(allowed("training") || allowed("matches")) && <button className="button button-secondary" onClick={() => onNavigate("agenda")}>Calendário</button>}
        </div>
      </section>
    </>}
  </div>;
}
