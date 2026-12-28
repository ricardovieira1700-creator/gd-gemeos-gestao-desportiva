import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signOutAndClearOfflineData } from "./lib/session-cleanup";

type AvailabilityStatus = "available" | "restricted" | "unavailable";
type TeamSeason = {
  id: string;
  teams: { name: string } | null;
  seasons: { name: string } | null;
};
type Profile = { id: string; full_name: string; login_code: string; role: string };
type Availability = {
  registration_id: string;
  status: AvailabilityStatus;
  coach_restriction: string | null;
  valid_until: string | null;
};
type RosterRow = {
  id: string;
  shirt_number: number | null;
  position: string | null;
  injured: boolean;
  athlete: { full_name: string } | null;
};
type Draft = { status: AvailabilityStatus; restriction: string; validUntil: string };

const statusLabels: Record<AvailabilityStatus, string> = {
  available: "Disponível",
  restricted: "Condicionado",
  unavailable: "Indisponível",
};

export default function SensitiveStaffView({
  client,
  profile,
  teamSeasons,
}: {
  client: SupabaseClient<any>;
  profile: Profile;
  teamSeasons: TeamSeason[];
}) {
  const [selectedTeamSeasonId, setSelectedTeamSeasonId] = useState(teamSeasons[0]?.id ?? "");
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(profile.role === "health_staff");
  const [savingId, setSavingId] = useState("");
  const [message, setMessage] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);
  const teamSeason = teamSeasons.find((item) => item.id === selectedTeamSeasonId) ?? teamSeasons[0];

  useEffect(() => {
    if (profile.role !== "health_staff" || !teamSeason) return;
    let active = true;
    async function loadAvailability() {
      setLoading(true);
      const [rosterResult, availabilityResult] = await Promise.all([
        client
          .from("registrations")
          .select("id, shirt_number, position, injured, athlete:athletes(full_name)")
          .eq("team_season_id", teamSeason.id)
          .eq("active", true)
          .order("shirt_number", { ascending: true, nullsFirst: false }),
        client
          .from("athlete_availability")
          .select("registration_id, status, coach_restriction, valid_until")
          .eq("team_season_id", teamSeason.id),
      ]);

      if (!active) return;
      if (rosterResult.error || availabilityResult.error) {
        setMessage("Não foi possível carregar a disponibilidade. Confirma a migração da Fase 4 e tenta novamente.");
        setRoster([]);
        setDrafts({});
      } else {
        const availability = new Map(
          ((availabilityResult.data ?? []) as Availability[]).map((item) => [item.registration_id, item]),
        );
        const normalized = ((rosterResult.data ?? []) as unknown as RosterRow[]).map((row) => ({
          ...row,
          athlete: Array.isArray(row.athlete) ? row.athlete[0] ?? null : row.athlete,
        }));
        setRoster(normalized);
        setDrafts(Object.fromEntries(normalized.map((row) => {
          const current = availability.get(row.id);
          return [row.id, {
            status: current?.status ?? (row.injured ? "unavailable" : "available"),
            restriction: current?.coach_restriction ?? "",
            validUntil: current?.valid_until ?? "",
          }];
        })));
        setMessage("");
      }
      setLoading(false);
    }
    void loadAvailability();
    return () => { active = false; };
  }, [client, profile.role, teamSeason?.id, reloadCounter]);

  function updateDraft(registrationId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [registrationId]: { ...current[registrationId], ...patch },
    }));
  }

  async function saveAvailability(registrationId: string) {
    const draft = drafts[registrationId];
    if (!draft) return;
    setSavingId(registrationId);
    setMessage("");
    const { error } = await client.rpc("set_athlete_availability", {
      p_registration_id: registrationId,
      p_status: draft.status,
      p_coach_restriction: draft.status === "available" ? null : draft.restriction.trim() || null,
      p_valid_until: draft.status === "available" ? null : draft.validUntil || null,
    });
    setSavingId("");
    if (error) {
      setMessage("Não foi possível guardar a disponibilidade. Confirma o acesso atribuído e tenta novamente.");
      return;
    }
    setMessage("Disponibilidade atualizada. A equipa técnica verá apenas este estado e a instrução necessária.");
    setReloadCounter((value) => value + 1);
  }

  if (!teamSeason) return null;
  const isHealth = profile.role === "health_staff";
  const sectionTitle = isHealth ? "Saúde e disponibilidade" : "Bem-estar e acompanhamento";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark brand-mark-small"><img className="brand-logo-image" src="/gd-gemeos-logo.png" alt="Grupo Desportivo de Gémeos" /></div>
          <div><strong>GD Gémeos</strong><small>Área profissional</small></div>
        </div>
        <nav className="side-nav" aria-label="Área profissional">
          <div className="nav-item active"><span className="nav-icon">◈</span>{sectionTitle}</div>
        </nav>
        <div className="sidebar-bottom">
          <span className="season-pill">{teamSeason.seasons?.name ?? "Época"}</span>
          <div className="user-card">
            <div className="avatar">{profile.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div>
            <div className="user-name"><strong>{profile.full_name}</strong><small>{isHealth ? "Equipa de saúde" : "Bem-estar"} · {profile.login_code}</small></div>
            <button className="icon-button" title="Terminar sessão" onClick={() => void signOutAndClearOfflineData(client)}>↗</button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark brand-mark-small"><img className="brand-logo-image" src="/gd-gemeos-logo.png" alt="Grupo Desportivo de Gémeos" /></div><strong>GD Gémeos</strong></div>
          <div className="topbar-context">
            {teamSeasons.length > 1 ? (
              <select value={teamSeason.id} onChange={(event) => setSelectedTeamSeasonId(event.target.value)} aria-label="Escolher equipa e época">
                {teamSeasons.map((item) => <option key={item.id} value={item.id}>{item.teams?.name} · {item.seasons?.name}</option>)}
              </select>
            ) : (
              <span>{teamSeason.teams?.name ?? "Equipa"} <i>·</i> {teamSeason.seasons?.name ?? "Época"}</span>
            )}
          </div>
          <button className="button button-secondary button-small" onClick={() => void signOutAndClearOfflineData(client)}>Terminar sessão</button>
        </header>

        <main className="page-content">
          <div className="page-stack">
            <div className="page-title-row">
              <div><p className="eyebrow">Acesso profissional reservado</p><h1>{sectionTitle}</h1><p className="muted">{teamSeason.teams?.name ?? "Equipa"} · {teamSeason.seasons?.name ?? "Época"}</p></div>
            </div>
            {message && <div className="notice-banner" role="status">{message}</div>}
            {isHealth ? (
              <>
                <section className="panel form-panel">
                  <div className="panel-heading"><div><p className="eyebrow">Partilha mínima</p><h2>Disponibilidade para a equipa técnica</h2></div></div>
                  <p className="muted">Os treinadores veem apenas o estado, a instrução prática e, se existir, a data até à qual se aplica. Não introduzas aqui diagnósticos.</p>
                </section>
                <section className="panel roster-panel">
                  <div className="roster-toolbar"><div><p className="eyebrow">Plantel atribuído</p><h2>Atletas</h2></div><span className="count-pill">{roster.length}</span></div>
                  {loading ? (
                    <div className="center-inline"><span className="loader" />A carregar atletas…</div>
                  ) : roster.length === 0 ? (
                    <div className="empty-state"><span className="empty-mark">♟</span><strong>Sem atletas ativos nesta equipa</strong><p>Quando o plantel estiver configurado, poderás indicar disponibilidade e restrições práticas.</p></div>
                  ) : (
                    <div className="sensitive-roster-list">
                      {roster.map((row) => {
                        const draft = drafts[row.id] ?? { status: "available" as AvailabilityStatus, restriction: "", validUntil: "" };
                        return (
                          <article className="sensitive-athlete-row" key={row.id}>
                            <div className="roster-player"><strong>{row.athlete?.full_name ?? "Atleta"}</strong><small>#{row.shirt_number ?? "—"} · {row.position ?? "Posição por definir"}</small></div>
                            <div className="form-grid sensitive-status-fields">
                              <label>Estado
                                <select value={draft.status} onChange={(event) => updateDraft(row.id, { status: event.target.value as AvailabilityStatus })}>
                                  {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                </select>
                              </label>
                              {draft.status !== "available" && <>
                                <label className="field-wide">Instrução prática para treinadores
                                  <input value={draft.restriction} maxLength={240} placeholder="Ex.: sem corrida até à data indicada" onChange={(event) => updateDraft(row.id, { restriction: event.target.value })} />
                                </label>
                                <label>Aplicável até
                                  <input type="date" value={draft.validUntil} onChange={(event) => updateDraft(row.id, { validUntil: event.target.value })} />
                                </label>
                              </>}
                            </div>
                            <button className="button button-primary button-small" disabled={savingId === row.id || (draft.status === "restricted" && !draft.restriction.trim())} onClick={() => void saveAvailability(row.id)}>
                              {savingId === row.id ? "A guardar…" : "Guardar estado"}
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
                <section className="panel form-panel phase-four-pending">
                  <div className="panel-heading"><div><p className="eyebrow">A preparar</p><h2>Registos clínicos, tratamentos e antropometria</h2></div></div>
                  <p className="muted">A área está protegida por função. A introdução de registos fica por ativar até definirmos os campos estritamente necessários e o prazo de conservação.</p>
                </section>
              </>
            ) : (
              <section className="panel form-panel phase-four-pending">
                <div className="panel-heading"><div><p className="eyebrow">Acesso reservado</p><h2>Dados escolares e psicológicos</h2></div></div>
                <p className="muted">Só profissionais de bem-estar designados poderão aceder a esta área. Os registos ficam por ativar até definirmos os campos necessários, o prazo de conservação e os cuidados aplicáveis a atletas menores.</p>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
