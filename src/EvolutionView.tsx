import FormDisclosure from "./FormDisclosure";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPlayedMinutes } from "./domain/minutes.js";
import { calculateSeasonStatistics } from "./domain/statistics.js";

type SeasonInfo = { name: string; starts_on: string; ends_on: string };
export type EvolutionTeamSeason = {
  id: string;
  team_id: string;
  season_id: string;
  teams: { name: string; category?: string } | null;
  seasons: SeasonInfo | null;
};

type Player = { id: string; full_name: string; shirt_number: number | null; active: boolean };
type Objective = {
  id: string; title: string; category: string; description: string | null; target: string | null;
  due_date: string | null; status: "planned" | "in_progress" | "achieved";
};
type Cycle = {
  id: string; parent_cycle_id: string | null; cycle_type: "mesocycle" | "microcycle";
  title: string; starts_on: string; ends_on: string; focus: string | null; notes: string | null;
};
type ModelDraft = {
  formation: string; build_up: string; attack: string; defense: string; transitions: string; set_pieces: string;
};
type MatchInfo = {
  id: string; status: "scheduled" | "live" | "finished"; is_home: boolean; home_score: number; away_score: number;
  period_count: number; period_length_minutes: number; actual_duration_seconds: number | null;
};
type SquadEntry = { match_id: string; registration_id: string; squad_role: "called_up" | "starter" | "substitute" };
type EventEntry = {
  match_id: string; sequence_number: number; elapsed_seconds: number; event_type: string;
  athlete_registration_id: string | null; related_registration_id: string | null;
};
type AttendanceEntry = { registration_id: string; status: string };
type ReviewEntry = { registration_id: string; technical_rating: number | null; tactical_rating: number | null };
const emptyModel: ModelDraft = { formation: "", build_up: "", attack: "", defense: "", transitions: "", set_pieces: "" };
const objectiveCategories = ["coletivo", "técnico", "tático", "físico", "competitivo"];

export default function EvolutionView({
  client, teamSeason, teamSeasons, profile, matches, trainings, onTeamSeasonChange, onSeasonCreated,
}: {
  client: SupabaseClient<any>;
  teamSeason: EvolutionTeamSeason;
  teamSeasons: EvolutionTeamSeason[];
  profile: { id: string; club_id: string; role: "admin" | "coach" | "coordinator" | "secretary" | "fiscal" | "health_staff" | "wellbeing_staff" };
  matches: MatchInfo[];
  trainings: { id: string }[];
  onTeamSeasonChange: (id: string) => void;
  onSeasonCreated: (season: EvolutionTeamSeason) => void;
}) {
  const [section, setSection] = useState<"planeamento" | "modelo" | "estatisticas" | "epocas">("planeamento");
  const [objectives, setObjectives] = useState<Objective[]>([]);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [draftModel, setDraftModel] = useState<ModelDraft>(emptyModel);
  const [squads, setSquads] = useState<SquadEntry[]>([]);
  const [events, setEvents] = useState<EventEntry[]>([]);
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [reviews, setReviews] = useState<ReviewEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);

  const [objectiveTitle, setObjectiveTitle] = useState("");
  const [objectiveCategory, setObjectiveCategory] = useState("coletivo");
  const [objectiveDescription, setObjectiveDescription] = useState("");
  const [objectiveTarget, setObjectiveTarget] = useState("");
  const [objectiveDueDate, setObjectiveDueDate] = useState("");

  const [cycleType, setCycleType] = useState<"mesocycle" | "microcycle">("mesocycle");
  const [cycleParent, setCycleParent] = useState("");
  const [cycleTitle, setCycleTitle] = useState("");
  const [cycleStart, setCycleStart] = useState("");
  const [cycleEnd, setCycleEnd] = useState("");
  const [cycleFocus, setCycleFocus] = useState("");
  const [cycleNotes, setCycleNotes] = useState("");

  const [newSeasonName, setNewSeasonName] = useState("");
  const [newSeasonStart, setNewSeasonStart] = useState("");
  const [newSeasonEnd, setNewSeasonEnd] = useState("");

  const matchIds = useMemo(() => matches.filter((match) => match.status === "finished").map((match) => match.id), [matches]);
  const matchKey = matchIds.join(",");
  const trainingIds = useMemo(() => trainings.map((training) => training.id), [trainings]);
  const trainingKey = trainingIds.join(",");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setMessage("");
      const [objectiveResult, cycleResult, modelResult, playerResult] = await Promise.all([
        client.from("season_objectives").select("id, title, category, description, target, due_date, status")
          .eq("team_season_id", teamSeason.id).order("due_date", { ascending: true, nullsFirst: true }),
        client.from("planning_cycles").select("id, parent_cycle_id, cycle_type, title, starts_on, ends_on, focus, notes")
          .eq("team_season_id", teamSeason.id).order("starts_on", { ascending: true }),
        client.from("game_models").select("formation, build_up, attack, defense, transitions, set_pieces")
          .eq("team_season_id", teamSeason.id).maybeSingle(),
        client.from("registrations").select("id, shirt_number, active, athlete:athletes(full_name)")
          .eq("team_season_id", teamSeason.id).order("shirt_number", { ascending: true, nullsFirst: false }),
      ]);
      if (!active) return;
      const baseErrors = [objectiveResult.error, cycleResult.error, modelResult.error, playerResult.error].filter(Boolean);
      if (baseErrors.length) setMessage("Não foi possível carregar alguns dados da Fase 2. Atualiza a página e tenta novamente.");
      setObjectives((objectiveResult.data ?? []) as Objective[]);
      setCycles((cycleResult.data ?? []) as Cycle[]);
      const modelData = modelResult.data as ModelDraft | null;
      setDraftModel({
        formation: modelData?.formation ?? "", build_up: modelData?.build_up ?? "", attack: modelData?.attack ?? "",
        defense: modelData?.defense ?? "", transitions: modelData?.transitions ?? "", set_pieces: modelData?.set_pieces ?? "",
      });
      const playerRows = (playerResult.data ?? []) as Array<{
        id: string; shirt_number: number | null; active: boolean;
        athlete: { full_name: string } | { full_name: string }[] | null;
      }>;
      setPlayers(playerRows.map((row) => ({
        id: row.id, shirt_number: row.shirt_number, active: row.active,
        full_name: Array.isArray(row.athlete) ? row.athlete[0]?.full_name ?? "Atleta" : row.athlete?.full_name ?? "Atleta",
      })));

      const [squadResult, eventResult, attendanceResult, reviewResult] = await Promise.all([
        matchIds.length
          ? client.from("match_squad").select("match_id, registration_id, squad_role").in("match_id", matchIds)
          : Promise.resolve({ data: [], error: null }),
        matchIds.length
          ? client.from("match_events").select("match_id, sequence_number, elapsed_seconds, event_type, athlete_registration_id, related_registration_id")
            .in("match_id", matchIds)
          : Promise.resolve({ data: [], error: null }),
        trainingIds.length
          ? client.from("attendance").select("registration_id, status").in("training_session_id", trainingIds)
          : Promise.resolve({ data: [], error: null }),
        matchIds.length
          ? client.from("athlete_match_reviews").select("registration_id, technical_rating, tactical_rating").in("match_id", matchIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      if ([squadResult.error, eventResult.error, attendanceResult.error, reviewResult.error].filter(Boolean).length) {
        setMessage("Algumas estatísticas não puderam ser carregadas. Confirma as permissões e tenta novamente.");
      }
      setSquads((squadResult.data ?? []) as SquadEntry[]);
      setEvents((eventResult.data ?? []) as EventEntry[]);
      setAttendance((attendanceResult.data ?? []) as AttendanceEntry[]);
      setReviews((reviewResult.data ?? []) as ReviewEntry[]);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [client, teamSeason.id, matchKey, trainingKey, reloadCounter]);

  const statistics = useMemo(() => calculateSeasonStatistics(players, matches, squads, events, attendance, reviews), [players, matches, squads, events, attendance, reviews]);
  const mesocycles = cycles.filter((cycle) => cycle.cycle_type === "mesocycle");

  async function addObjective(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const { error } = await client.from("season_objectives").insert({
      team_season_id: teamSeason.id, title: objectiveTitle.trim(), category: objectiveCategory,
      description: objectiveDescription.trim() || null, target: objectiveTarget.trim() || null,
      due_date: objectiveDueDate || null, created_by: profile.id,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível guardar o objetivo. Confirma os dados e tenta novamente."); return; }
    setObjectiveTitle(""); setObjectiveDescription(""); setObjectiveTarget(""); setObjectiveDueDate("");
    setMessage("Objetivo guardado."); setReloadCounter((value) => value + 1);
  }

  async function changeObjectiveStatus(objective: Objective, status: Objective["status"]) {
    const { error } = await client.from("season_objectives").update({ status }).eq("id", objective.id);
    if (error) { setMessage("Não foi possível atualizar o estado do objetivo."); return; }
    setObjectives((current) => current.map((item) => item.id === objective.id ? { ...item, status } : item));
    setMessage("Estado do objetivo atualizado.");
  }

  async function removeObjective(objective: Objective) {
    if (!window.confirm(`Apagar o objetivo “${objective.title}”?`)) return;
    const { error } = await client.from("season_objectives").delete().eq("id", objective.id);
    if (error) { setMessage("Não foi possível apagar o objetivo."); return; }
    setObjectives((current) => current.filter((item) => item.id !== objective.id));
    setMessage("Objetivo apagado.");
  }

  async function addCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const { error } = await client.from("planning_cycles").insert({
      team_season_id: teamSeason.id, parent_cycle_id: cycleType === "microcycle" ? cycleParent : null,
      cycle_type: cycleType, title: cycleTitle.trim(), starts_on: cycleStart, ends_on: cycleEnd,
      focus: cycleFocus.trim() || null, notes: cycleNotes.trim() || null, created_by: profile.id,
    });
    setBusy(false);
    if (error) { setMessage("Não foi possível guardar o ciclo. Confirma as datas e, no microciclo, o mesociclo associado."); return; }
    setCycleTitle(""); setCycleFocus(""); setCycleNotes(""); setCycleParent("");
    setMessage("Ciclo de planeamento guardado."); setReloadCounter((value) => value + 1);
  }

  async function removeCycle(cycle: Cycle) {
    const childCount = cycles.filter((item) => item.parent_cycle_id === cycle.id).length;
    const detail = childCount ? ` Também serão apagados os ${childCount} microciclos associados.` : "";
    if (!window.confirm(`Apagar “${cycle.title}”?${detail}`)) return;
    const { error } = await client.from("planning_cycles").delete().eq("id", cycle.id);
    if (error) { setMessage("Não foi possível apagar o ciclo."); return; }
    setMessage("Ciclo apagado."); setReloadCounter((value) => value + 1);
  }

  async function saveGameModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const { error } = await client.from("game_models").upsert({
      team_season_id: teamSeason.id, ...draftModel, updated_by: profile.id, updated_at: new Date().toISOString(),
    }, { onConflict: "team_season_id" });
    setBusy(false);
    if (error) { setMessage("Não foi possível guardar o modelo de jogo."); return; }
    setMessage("Modelo de jogo guardado.");
  }

  async function createSeason(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const { data, error } = await client.rpc("create_team_season_archive", {
      p_source_team_season_id: teamSeason.id, p_name: newSeasonName.trim(),
      p_starts_on: newSeasonStart, p_ends_on: newSeasonEnd,
    });
    setBusy(false);
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) { setMessage("Não foi possível criar a época. Confirma o nome e as datas; o nome tem de ser único."); return; }
    const nextSeason: EvolutionTeamSeason = {
      id: row.team_season_id, team_id: teamSeason.team_id, season_id: row.season_id,
      teams: teamSeason.teams,
      seasons: { name: row.season_name, starts_on: row.starts_on, ends_on: row.ends_on },
    };
    onSeasonCreated(nextSeason);
    setNewSeasonName(""); setNewSeasonStart(""); setNewSeasonEnd("");
    setMessage("Época criada e arquivada. Podes abri-la na lista abaixo.");
  }

  return (
    <div className="page-stack">
      <div className="page-title-row">
        <div><p className="eyebrow">Época {teamSeason.seasons?.name ?? ""}</p><h1>Evolução</h1><p className="muted">Planeamento, modelo de jogo e histórico da equipa.</p></div>
      </div>
      {message && <div className="notice-banner" role="status">{message}</div>}
      <div className="segmented-control evolution-tabs" role="tablist" aria-label="Áreas da Fase 2">
        <button type="button" className={section === "planeamento" ? "selected" : ""} onClick={() => setSection("planeamento")}>Planeamento</button>
        <button type="button" className={section === "modelo" ? "selected" : ""} onClick={() => setSection("modelo")}>Modelo de jogo</button>
        <button type="button" className={section === "estatisticas" ? "selected" : ""} onClick={() => setSection("estatisticas")}>Estatísticas</button>
        <button type="button" className={section === "epocas" ? "selected" : ""} onClick={() => setSection("epocas")}>Épocas</button>
      </div>
      {loading ? <div className="center-inline"><span className="loader" />A carregar planeamento e histórico…</div> : (
        <>
          {section === "planeamento" && (
            <div className="page-stack">
              <div className="evolution-grid">
                <FormDisclosure title="Objetivos da equipa"><form className="panel form-panel" onSubmit={(event) => void addObjective(event)}>
                  <div className="panel-heading"><div><p className="eyebrow">Época {teamSeason.seasons?.name}</p><h2>Objetivos da equipa</h2></div></div>
                  <div className="form-grid">
                    <label className="field-wide">Objetivo<input value={objectiveTitle} onChange={(event) => setObjectiveTitle(event.target.value)} required maxLength={120} placeholder="Ex.: melhorar a saída de bola" /></label>
                    <label>Área<select value={objectiveCategory} onChange={(event) => setObjectiveCategory(event.target.value)}>{objectiveCategories.map((item) => <option key={item} value={item}>{capitalize(item)}</option>)}</select></label>
                    <label>Data-alvo<input type="date" value={objectiveDueDate} onChange={(event) => setObjectiveDueDate(event.target.value)} /></label>
                    <label className="field-wide">Como medir<input value={objectiveTarget} onChange={(event) => setObjectiveTarget(event.target.value)} maxLength={160} placeholder="Ex.: sofrer menos golos nos últimos 15 minutos" /></label>
                    <label className="field-wide">Notas<textarea value={objectiveDescription} onChange={(event) => setObjectiveDescription(event.target.value)} rows={3} maxLength={1000} /></label>
                  </div>
                  <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar objetivo"}</button>
                </form></FormDisclosure>

                <FormDisclosure title="Planeamento de treino"><form className="panel form-panel" onSubmit={(event) => void addCycle(event)}>
                  <div className="panel-heading"><div><p className="eyebrow">Mesociclos e microciclos</p><h2>Planeamento de treino</h2></div></div>
                  <div className="form-grid">
                    <label>Tipo<select value={cycleType} onChange={(event) => { setCycleType(event.target.value as typeof cycleType); setCycleParent(""); }}><option value="mesocycle">Mesociclo</option><option value="microcycle">Microciclo</option></select></label>
                    {cycleType === "microcycle" && <label>Mesociclo<select value={cycleParent} onChange={(event) => setCycleParent(event.target.value)} required><option value="">Seleciona o mesociclo</option>{mesocycles.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.title}</option>)}</select></label>}
                    <label className="field-wide">Nome<input value={cycleTitle} onChange={(event) => setCycleTitle(event.target.value)} required maxLength={120} placeholder={cycleType === "mesocycle" ? "Ex.: preparação para a primeira volta" : "Ex.: semana de competição"} /></label>
                    <label>Início<input type="date" value={cycleStart} onChange={(event) => setCycleStart(event.target.value)} required /></label>
                    <label>Fim<input type="date" value={cycleEnd} onChange={(event) => setCycleEnd(event.target.value)} required /></label>
                    <label className="field-wide">Foco principal<input value={cycleFocus} onChange={(event) => setCycleFocus(event.target.value)} maxLength={160} placeholder="Ex.: organização defensiva" /></label>
                    <label className="field-wide">Notas<textarea value={cycleNotes} onChange={(event) => setCycleNotes(event.target.value)} rows={3} maxLength={1000} /></label>
                  </div>
                  <button className="button button-primary" disabled={busy || (cycleType === "microcycle" && mesocycles.length === 0)}>{busy ? "A guardar…" : "Guardar ciclo"}</button>
                  {cycleType === "microcycle" && mesocycles.length === 0 && <p className="privacy-hint">Cria primeiro um mesociclo para poderes associar o microciclo.</p>}
                </form></FormDisclosure>
              </div>
              <section className="panel form-panel">
                <div className="panel-heading"><div><p className="eyebrow">Acompanhamento</p><h2>Objetivos definidos</h2></div><span className="count-pill">{objectives.length}</span></div>
                {objectives.length === 0 ? <EmptyState title="Ainda sem objetivos" detail="Define metas para esta equipa e acompanha o estado ao longo da época." /> : (
                  <div className="evolution-card-list">
                    {objectives.map((objective) => (
                      <article className="evolution-item" key={objective.id}>
                        <div className="evolution-item-copy"><span className="event-type">{capitalize(objective.category)}{objective.due_date ? ` · até ${formatDate(objective.due_date)}` : ""}</span><strong>{objective.title}</strong>{objective.target && <small><b>Medida:</b> {objective.target}</small>}{objective.description && <small>{objective.description}</small>}</div>
                        <select aria-label={`Estado do objetivo ${objective.title}`} value={objective.status} onChange={(event) => void changeObjectiveStatus(objective, event.target.value as Objective["status"])}><option value="planned">Planeado</option><option value="in_progress">Em curso</option><option value="achieved">Concluído</option></select>
                        <button className="text-button danger-text" type="button" onClick={() => void removeObjective(objective)}>Apagar</button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
              <section className="panel form-panel">
                <div className="panel-heading"><div><p className="eyebrow">Calendário de trabalho</p><h2>Ciclos de planeamento</h2></div><span className="count-pill">{cycles.length}</span></div>
                {cycles.length === 0 ? <EmptyState title="Ainda sem ciclos" detail="Cria mesociclos e organiza cada um em microciclos semanais." /> : (
                  <div className="evolution-card-list">
                    {cycles.map((cycle) => (
                      <article className="evolution-item" key={cycle.id}>
                        <div className="evolution-item-copy"><span className="event-type">{cycle.cycle_type === "mesocycle" ? "Mesociclo" : `Microciclo · ${mesocycles.find((parent) => parent.id === cycle.parent_cycle_id)?.title ?? "sem mesociclo"}`} · {formatDate(cycle.starts_on)} – {formatDate(cycle.ends_on)}</span><strong>{cycle.title}</strong>{cycle.focus && <small><b>Foco:</b> {cycle.focus}</small>}{cycle.notes && <small>{cycle.notes}</small>}</div>
                        <button className="text-button danger-text" type="button" onClick={() => void removeCycle(cycle)}>Apagar</button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {section === "modelo" && (
            <form className="panel form-panel game-model-panel" onSubmit={(event) => void saveGameModel(event)}>
              <div className="panel-heading"><div><p className="eyebrow">Identidade da equipa · {teamSeason.seasons?.name}</p><h2>Modelo de jogo</h2></div></div>
              <p className="muted">Regista os princípios que orientam a equipa. Podes completar ou alterar esta ficha ao longo da época.</p>
              <div className="form-grid">
                <label>Sistema base<input value={draftModel.formation} onChange={(event) => setDraftModel((current) => ({ ...current, formation: event.target.value }))} maxLength={30} placeholder="Ex.: 4-3-3" /></label>
                <label>Saída de bola<textarea value={draftModel.build_up} onChange={(event) => setDraftModel((current) => ({ ...current, build_up: event.target.value }))} rows={3} maxLength={1000} /></label>
                <label>Princípios ofensivos<textarea value={draftModel.attack} onChange={(event) => setDraftModel((current) => ({ ...current, attack: event.target.value }))} rows={4} maxLength={1500} /></label>
                <label>Princípios defensivos<textarea value={draftModel.defense} onChange={(event) => setDraftModel((current) => ({ ...current, defense: event.target.value }))} rows={4} maxLength={1500} /></label>
                <label>Transições<textarea value={draftModel.transitions} onChange={(event) => setDraftModel((current) => ({ ...current, transitions: event.target.value }))} rows={4} maxLength={1500} /></label>
                <label>Bolas paradas<textarea value={draftModel.set_pieces} onChange={(event) => setDraftModel((current) => ({ ...current, set_pieces: event.target.value }))} rows={4} maxLength={1500} /></label>
              </div>
              <p className="privacy-hint">Não incluas informações médicas, escolares ou psicológicas nas notas do modelo de jogo.</p>
              <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar modelo de jogo"}</button>
            </form>
          )}

          {section === "estatisticas" && <StatisticsSection stats={statistics} players={players} matchesPlayed={statistics.played} />}

          {section === "epocas" && (
            <div className="page-stack">
              {profile.role === "admin" && (
                <FormDisclosure title="Criar época"><form className="panel form-panel" onSubmit={(event) => void createSeason(event)}>
                  <div className="panel-heading"><div><p className="eyebrow">Arquivo da equipa</p><h2>Criar época</h2></div></div>
                  <div className="form-grid">
                    <label className="field-wide">Nome da época<input value={newSeasonName} onChange={(event) => setNewSeasonName(event.target.value)} required maxLength={30} placeholder="Ex.: 2027/2028" /></label>
                    <label>Data de início<input type="date" value={newSeasonStart} onChange={(event) => setNewSeasonStart(event.target.value)} required /></label>
                    <label>Data de fim<input type="date" value={newSeasonEnd} onChange={(event) => setNewSeasonEnd(event.target.value)} required /></label>
                  </div>
                  <button className="button button-primary" disabled={busy}>{busy ? "A criar…" : "Criar época"}</button>
                </form></FormDisclosure>
              )}
              <section className="panel form-panel">
                <div className="panel-heading"><div><p className="eyebrow">Arquivo</p><h2>Épocas da equipa</h2></div><span className="count-pill">{teamSeasons.filter((item) => item.team_id === teamSeason.team_id).length}</span></div>
                <div className="evolution-card-list">
                  {[...teamSeasons].filter((item) => item.team_id === teamSeason.team_id).sort((a, b) => (b.seasons?.starts_on ?? "").localeCompare(a.seasons?.starts_on ?? "")).map((item) => {
                    const selected = item.id === teamSeason.id;
                    const today = new Date().toISOString().slice(0, 10);
                    const status = item.seasons && today < item.seasons.starts_on ? "Futura" : item.seasons && today > item.seasons.ends_on ? "Arquivada" : "Em curso";
                    return <article className="evolution-item season-item" key={item.id}><div className="evolution-item-copy"><span className="event-type">{status} · {formatDate(item.seasons?.starts_on ?? "")} – {formatDate(item.seasons?.ends_on ?? "")}</span><strong>{item.seasons?.name ?? "Época"}</strong><small>{item.teams?.name ?? "Equipa"} · {selected ? "Aberta agora" : "Dados separados por época"}</small></div>{selected ? <span className="season-open-pill">Selecionada</span> : <button className="button button-secondary button-small" type="button" onClick={() => onTeamSeasonChange(item.id)}>Abrir época</button>}</article>;
                  })}
                </div>
              </section>
              <p className="privacy-hint">Cada época mantém plantel, planeamento, presenças e jogos separados. Abrir uma época anterior não altera os seus dados.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatisticsSection({ stats, players, matchesPlayed }: { stats: ReturnType<typeof calculateSeasonStatistics>; players: Player[]; matchesPlayed: number }) {
  type Row = ReturnType<typeof calculateSeasonStatistics>["players"][number];
  const metrics = [
    ["name", "Nome"], ["goals", "Golos"], ["assists", "Assistências"], ["minutes", "Minutos"],
    ["starts", "Titularidades"], ["appearances", "Jogos"], ["yellow", "Cartões amarelos"],
    ["red", "Cartões vermelhos"], ["technical", "Média técnica"], ["tactical", "Média tática"],
    ["attendance", "Assiduidade"],
  ] as const;
  type Metric = typeof metrics[number][0];
  const [sortBy, setSortBy] = useState<Metric>("name");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [search, setSearch] = useState("");
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-PT");
  function value(row: Row, metric: Exclude<Metric, "name">): number | null {
    switch (metric) {
      case "goals": return row.goals;
      case "assists": return row.assists;
      case "minutes": return row.seconds || null;
      case "starts": return row.starts;
      case "appearances": return row.appearances;
      case "yellow": return row.yellowCards;
      case "red": return row.redCards;
      case "technical": return row.technicalCount ? row.technicalTotal / row.technicalCount : null;
      case "tactical": return row.tacticalCount ? row.tacticalTotal / row.tacticalCount : null;
      case "attendance": return row.attendanceSessions ? row.attended / row.attendanceSessions : null;
    }
  }
  const ranked = [...stats.players].filter(row => normalize(row.player.full_name).includes(normalize(search))).sort((a,b) => {
    const byName = a.player.full_name.localeCompare(b.player.full_name, "pt-PT");
    if (sortBy === "name") return order === "asc" ? byName : -byName;
    const av = value(a, sortBy), bv = value(b, sortBy);
    if (av === null || bv === null) return av === bv ? byName : av === null ? 1 : -1;
    return (order === "asc" ? av - bv : bv - av) || byName;
  });

  return (
    <div className="page-stack">
      <section className="evolution-stat-grid">
        <Stat label="Jogos terminados" value={String(stats.played)} detail="nesta época" />
        <Stat label="Vitórias · empates · derrotas" value={`${stats.wins} · ${stats.draws} · ${stats.losses}`} detail="resultados da equipa" />
        <Stat label="Golos" value={`${stats.goalsFor} – ${stats.goalsAgainst}`} detail="marcados – sofridos" />
        <Stat label="Assiduidade média" value={stats.attendanceRate === null ? "—" : `${stats.attendanceRate}%`} detail={`${stats.attended} presenças em ${stats.attendanceSessions} registos`} />
      </section>
      {matchesPlayed === 0 && <EmptyState title="Ainda sem jogos terminados" detail="As estatísticas de jogo aparecem aqui assim que existirem resultados e convocatórias registadas." />}
      <section className="panel form-panel table-panel">
        <div className="panel-heading"><div><p className="eyebrow">Desempenho individual</p><h2>Estatísticas por atleta</h2></div><span className="count-pill">{players.length}</span></div>
        <div className="statistics-filters">
          <label>Pesquisar atleta<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome do atleta" /></label>
          <label>Ordenar por<select value={sortBy} onChange={event => { const metric = event.target.value as Metric; setSortBy(metric); setOrder(metric === "name" ? "asc" : "desc"); }}>
            {metrics.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Ordem<select value={order} onChange={event => setOrder(event.target.value as "asc" | "desc")}>
            <option value="desc">{sortBy === "name" ? "Z–A" : "Maior primeiro"}</option>
            <option value="asc">{sortBy === "name" ? "A–Z" : "Menor primeiro"}</option>
          </select></label>
        </div>
        <div className="table-scroll"><table className="evolution-table"><thead><tr><th>Atleta</th><th>Jogos</th><th>Onze</th><th>Minutos</th><th>Golos</th><th>Assist.</th><th>Cartões</th><th>Média Téc.</th><th>Média Tát.</th></tr></thead><tbody>
          {ranked.map((row) => <tr key={row.player.id}><td><strong>{row.player.full_name}</strong>{!row.player.active && <small>Fora do plantel</small>}</td><td>{row.appearances}</td><td>{row.starts}</td><td>{row.seconds ? formatPlayedMinutes(row.seconds).minutes : "—"}</td><td>{row.goals}</td><td>{row.assists}</td><td>{row.yellowCards}A · {row.redCards}V</td><td>{row.technicalCount ? (row.technicalTotal / row.technicalCount).toFixed(1) : "—"}</td><td>{row.tacticalCount ? (row.tacticalTotal / row.tacticalCount).toFixed(1) : "—"}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className="panel form-panel table-panel">
        <div className="panel-heading"><div><p className="eyebrow">Mapa de assiduidade</p><h2>Presenças nos treinos</h2></div><span className="count-pill">{stats.attendanceSessions} sessões registadas</span></div>
        <p className="privacy-hint">“Presente” e “condicionado” contam como presença. Estados pendentes ficam fora da percentagem.</p>
        <div className="table-scroll"><table className="evolution-table attendance-map"><thead><tr><th>Atleta</th><th>Presenças</th><th>Registos fechados</th><th>Assiduidade</th></tr></thead><tbody>
          {stats.players.map((row) => <tr key={row.player.id}><td><strong>{row.player.full_name}</strong></td><td>{row.attended}</td><td>{row.attendanceSessions}</td><td><div className="attendance-meter"><span><i style={{ width: `${row.attendanceSessions ? Math.round(row.attended / row.attendanceSessions * 100) : 0}%` }} /></span><b>{row.attendanceSessions ? `${Math.round(row.attended / row.attendanceSessions * 100)}%` : "—"}</b></div></td></tr>)}
        </tbody></table></div>
      </section>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="stat-card"><div className="stat-card-top">{label}<span className="stat-icon">↗</span></div><strong>{value}</strong><small>{detail}</small></article>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-mark">＋</span><strong>{title}</strong><p>{detail}</p></div>;
}

function capitalize(value: string) { return value.charAt(0).toUpperCase() + value.slice(1); }
function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value + (value.length === 10 ? "T12:00:00" : ""));
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short", timeZone: "Europe/Lisbon" }).format(date).replace(".", "");
}

