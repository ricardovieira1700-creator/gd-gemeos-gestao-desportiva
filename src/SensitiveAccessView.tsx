import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Domain = "health" | "wellbeing";
type StaffRole = "health_staff" | "wellbeing_staff";
type TeamSeason = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type StaffProfile = { id: string; full_name: string; login_code: string; role: StaffRole };
type Assignment = { id: string; profile_id: string; domain: Domain; created_at: string };
const domains: { id: Domain; label: string; role: StaffRole; title: string; detail: string }[] = [
  { id: "health", label: "Saúde", role: "health_staff", title: "Saúde, tratamentos e antropometria", detail: "Apenas profissionais de saúde designados à equipa." },
  { id: "wellbeing", label: "Bem-estar", role: "wellbeing_staff", title: "Escolar e psicológico", detail: "Apenas profissionais de bem-estar designados à equipa." },
];

export default function SensitiveAccessView({
  client,
  clubId,
  profileId,
  teamSeason,
}: {
  client: SupabaseClient<any>;
  clubId: string;
  profileId: string;
  teamSeason: TeamSeason;
}) {
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<Record<Domain, string>>({ health: "", wellbeing: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadAssignments() {
      setLoading(true);
      const [profileResult, assignmentResult] = await Promise.all([
        client.from("profiles").select("id, full_name, login_code, role").eq("club_id", clubId).in("role", ["health_staff", "wellbeing_staff"]).order("full_name"),
        client.from("sensitive_access_assignments").select("id, profile_id, domain, created_at").eq("team_season_id", teamSeason.id).order("created_at"),
      ]);
      if (!active) return;
      if (profileResult.error || assignmentResult.error) {
        setMessage("Não foi possível carregar as permissões sensíveis. Confirma a migração da Fase 4 e tenta novamente.");
      } else {
        setProfiles((profileResult.data ?? []) as StaffProfile[]);
        setAssignments((assignmentResult.data ?? []) as Assignment[]);
        setMessage("");
      }
      setLoading(false);
    }
    void loadAssignments();
    return () => { active = false; };
  }, [client, clubId, teamSeason.id, reloadCounter]);

  async function assign(domain: Domain) {
    const selectedProfileId = selectedProfile[domain];
    if (!selectedProfileId) return;
    setBusy(domain);
    setMessage("");
    const { error } = await client.from("sensitive_access_assignments").insert({
      club_id: clubId,
      profile_id: selectedProfileId,
      team_season_id: teamSeason.id,
      domain,
      created_by: profileId,
    });
    setBusy("");
    if (error) {
      setMessage("Não foi possível atribuir o acesso. Confirma que o perfil tem a função correspondente e tenta novamente.");
      return;
    }
    setSelectedProfile((current) => ({ ...current, [domain]: "" }));
    setMessage("Acesso atribuído à equipa e época selecionadas.");
    setReloadCounter((value) => value + 1);
  }

  async function remove(assignment: Assignment, name: string) {
    if (!window.confirm(`Retirar o acesso de ${name} a esta área?`)) return;
    setBusy(assignment.id);
    setMessage("");
    const { error } = await client.from("sensitive_access_assignments").delete().eq("id", assignment.id);
    setBusy("");
    if (error) {
      setMessage("Não foi possível retirar este acesso.");
      return;
    }
    setMessage("Acesso retirado.");
    setReloadCounter((value) => value + 1);
  }

  return (
    <div className="page-stack">
      {message && <div className="notice-banner" role="status">{message}</div>}
      <section className="panel form-panel sensitive-access-intro">
        <div className="panel-heading"><div><p className="eyebrow">Direção · controlo de acessos</p><h2>{teamSeason.teams?.name ?? "Equipa"} · {teamSeason.seasons?.name ?? "Época"}</h2></div></div>
        <p className="muted">A direção gere quem entra em cada área, mas não lê notas clínicas, escolares ou psicológicas. Os treinadores recebem só a disponibilidade e a instrução prática necessária.</p>
      </section>
      {domains.map((domain) => {
        const staff = profiles.filter((profile) => profile.role === domain.role);
        const assigned = assignments.filter((assignment) => assignment.domain === domain.id);
        const available = staff.filter((profile) => !assigned.some((assignment) => assignment.profile_id === profile.id));
        return (
          <section className="panel roster-panel" key={domain.id}>
            <div className="roster-toolbar"><div><p className="eyebrow">Acesso por função</p><h2>{domain.title}</h2></div><span className="count-pill">{assigned.length}</span></div>
            <p className="muted">{domain.detail}</p>
            {loading ? <div className="center-inline"><span className="loader" />A carregar acessos…</div> : assigned.length === 0 ? (
              <div className="empty-state"><span className="empty-mark">◈</span><strong>Sem profissionais atribuídos</strong><p>{staff.length === 0 ? "Ainda não existem contas com este tipo de perfil. Quando forem criadas, poderás atribuí-las aqui." : "Seleciona um profissional abaixo para lhe dar acesso a esta equipa e época."}</p></div>
            ) : (
              <div className="roster-list">
                {assigned.map((assignment) => {
                  const person = staff.find((candidate) => candidate.id === assignment.profile_id);
                  if (!person) return null;
                  return <div className="roster-row staff-row" key={assignment.id}>
                    <span className="shirt-number">{person.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
                    <span className="roster-player"><strong>{person.full_name}</strong><small>{person.login_code || "ID pendente"} · acesso a {domain.label.toLowerCase()}</small></span>
                    <button className="button button-secondary button-small" disabled={busy === assignment.id} onClick={() => void remove(assignment, person.full_name)}>{busy === assignment.id ? "A retirar…" : "Retirar"}</button>
                  </div>;
                })}
              </div>
            )}
            {!loading && available.length > 0 && <form className="form-grid sensitive-assign-form" onSubmit={(event) => { event.preventDefault(); void assign(domain.id); }}>
              <label className="field-wide">Profissional
                <select value={selectedProfile[domain.id]} onChange={(event) => setSelectedProfile((current) => ({ ...current, [domain.id]: event.target.value }))} required>
                  <option value="">Seleciona um profissional</option>
                  {available.map((person) => <option key={person.id} value={person.id}>{person.full_name} · {person.login_code}</option>)}
                </select>
              </label>
              <button className="button button-primary" disabled={busy === domain.id}>{busy === domain.id ? "A atribuir…" : "Atribuir acesso"}</button>
            </form>}
            {!loading && staff.length > 0 && available.length === 0 && <p className="privacy-hint">Todos os profissionais desta área já têm acesso a esta equipa e época.</p>}
          </section>
        );
      })}
    </div>
  );
}
