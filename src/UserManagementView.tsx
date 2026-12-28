import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isInternalStaffRole, staffRoleLabel } from "./domain/staff-access.js";
import { normalizeSearch } from "./domain/quick-search.js";
import { staffAreas, type StaffArea } from "./domain/staff-areas";
import ActionDialog from "./ActionDialog";

type StaffRole = "admin" | "secretary" | "fiscal" | "coordinator" | "coach" | "health_staff" | "wellbeing_staff";
type TeamOption = { id: string; label: string };
type ManagedUser = {
  id: string;
  full_name: string;
  role: StaffRole;
  login_code: string;
  email: string;
  is_active: boolean;
  last_sign_in_at: string | null;
  team_season_ids: string[];
  areas?: StaffArea[] | null;
};
type UserDraft = { id: string | null; full_name: string; email: string; role: StaffRole; team_season_ids: string[] };

const editableRoles: { role: StaffRole; description: string }[] = [
  { role: "admin", description: "Controlo total e gestão de acessos." },
  { role: "secretary", description: "Gestão administrativa e financeira." },
  { role: "fiscal", description: "Consulta financeira para auditoria." },
  { role: "coordinator", description: "Acesso às equipas atribuídas e coordenação do escalão." },
  { role: "coach", description: "Acesso apenas às equipas atribuídas." },
  { role: "health_staff", description: "Acesso clínico atribuído pela direção." },
  { role: "wellbeing_staff", description: "Acesso de bem-estar atribuído pela direção." },
];

export default function UserManagementView({ client, clubId, teamOptions }: {
  client: SupabaseClient<any>;
  clubId: string;
  teamOptions: TeamOption[];
}) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [draft, setDraft] = useState<UserDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);
  const [search, setSearch] = useState("");
  const [accessLink, setAccessLink] = useState("");

  async function invoke(action: string, values: Record<string, unknown> = {}) {
    const { data, error: invokeError } = await client.functions.invoke("manage-club-users", {
      body: { action, ...values },
    });
    if (invokeError) {
      const response = "context" in invokeError ? invokeError.context : null;
      if (response instanceof Response) {
        const detail = await response.clone().json().catch(() => null) as { error?: string } | null;
        if (detail?.error) throw new Error(detail.error);
      }
      throw new Error("Não foi possível concluir a operação. Confirma a ligação e tenta novamente.");
    }
    if (data?.error) throw new Error(String(data.error));
    return data;
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setUsers([]);
    void (async () => {
      const data = await invoke("list", { club_id: clubId });
      if (!active) return;
      const users = (data?.users ?? []).filter((user: ManagedUser) => isInternalStaffRole(user.role)) as ManagedUser[];
      const permissions = users.length
        ? await client.from("staff_area_permissions").select("profile_id, areas").in("profile_id", users.map(user => user.id))
        : { data: [], error: null };
      if (permissions.error) throw new Error("Não foi possível carregar as permissões por área.");
      const byUser = new Map((permissions.data ?? []).map((row: { profile_id: string; areas: StaffArea[] }) => [row.profile_id, row.areas]));
      if (active) setUsers(users.map(user => ({ ...user, areas: byUser.get(user.id) ?? null })));
    })().catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Não foi possível carregar as contas.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [client, clubId, reloadCounter]);

  const visibleUsers = useMemo(() => {
    const term = normalizeSearch(search);
    return users.filter((user) => !term || [user.full_name, user.email, user.login_code, staffRoleLabel(user.role)]
      .some((value) => normalizeSearch(value ?? "").includes(term)));
  }, [users, search]);

  function startCreate() {
    setMessage(""); setError("");
    setDraft({ id: null, full_name: "", email: "", role: "coach", team_season_ids: [] });
  }

  function startEdit(user: ManagedUser) {
    setMessage(""); setError("");
    setDraft({ id: user.id, full_name: user.full_name, email: user.email, role: user.role, team_season_ids: user.team_season_ids });
  }

  async function saveUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setMessage(""); setError("");
    try {
      if (draft.id) {
        const result = await invoke("update", {
          club_id: clubId,
          target_user_id: draft.id,
          full_name: draft.full_name.trim(),
          role: draft.role,
          email: draft.email.trim().toLowerCase(),
          team_season_ids: draft.team_season_ids,
        });
        setMessage(result?.warning ?? "Conta atualizada. Se o email mudou, a confirmação foi enviada para o novo endereço.");
      } else {
        const result = await invoke("invite", {
          club_id: clubId,
          full_name: draft.full_name.trim(),
          email: draft.email.trim().toLowerCase(),
          role: draft.role,
          team_season_ids: draft.team_season_ids,
        });
        if (result?.link) setAccessLink(String(result.link));
        setMessage(result?.email_sent ? "Conta criada. O email de ativação foi enviado." : result?.link
          ? "Conta criada, mas o email não foi enviado. Partilha a ligação de ativação com a pessoa."
          : "Conta criada. Gera uma ligação de acesso na lista de utilizadores.");
      }
      setDraft(null);
      setReloadCounter((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar a conta.");
    } finally { setBusy(false); }
  }

  async function setActive(user: ManagedUser, nextActive: boolean) {
    if (!nextActive && !window.confirm(`Bloquear o acesso de ${user.full_name}? As permissões na base de dados são retiradas imediatamente.`)) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await invoke("set_active", { club_id: clubId, target_user_id: user.id, is_active: nextActive });
      setMessage(result?.warning ?? (nextActive ? "Conta reativada." : "Conta desativada e acesso aos dados revogado."));
      setReloadCounter((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o estado da conta.");
    } finally { setBusy(false); }
  }

  async function sendPasswordReset(user: ManagedUser) {
    if (!window.confirm(`Enviar um email a ${user.full_name} para redefinir a palavra-passe?`)) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await invoke("send_password_reset", { club_id: clubId, target_user_id: user.id });
      if (result?.email_sent) setMessage("Email de recuperação enviado.");
      else if (result?.link) {
        setAccessLink(String(result.link));
        setMessage("O email não foi enviado. Partilha a ligação de recuperação com a pessoa.");
      } else throw new Error("Não foi possível gerar a ligação de recuperação.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível gerar a ligação de recuperação.");
    } finally { setBusy(false); }
  }

  async function createAccessLink(user: ManagedUser) {
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await invoke("create_access_link", { club_id: clubId, target_user_id: user.id });
      if (!result?.link) throw new Error("Não foi possível gerar a ligação.");
      setAccessLink(String(result.link));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível gerar a ligação.");
    } finally { setBusy(false); }
  }

  return (
    <div className="page-stack user-management-view">
      <div className="page-title-row">
        <div><p className="eyebrow">Acessos internos · Direção</p><h1>Gestão de Utilizadores</h1><p className="muted">Contas individuais para quem trabalha no clube. Atletas e encarregados não têm contas nesta área.</p></div>
        <button className="button button-primary" disabled={busy || loading} onClick={startCreate}>Convidar utilizador</button>
      </div>
      {message && <div className="notice-banner" role="status">{message}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      {accessLink && <ActionDialog label="Ligação de acesso" onClose={() => setAccessLink("")}>
        <div className="form-panel"><h2>Ligação de acesso</h2>
          <p>Partilha esta ligação apenas com a pessoa a quem pertence a conta. Permite definir a palavra-passe e só pode ser usada uma vez.</p>
          <label>Ligação<input readOnly value={accessLink} onFocus={(event) => event.target.select()} /></label>
          <button type="button" className="button button-primary" onClick={() => {
            void navigator.clipboard.writeText(accessLink).then(() => setMessage("Ligação copiada.")).catch(() => setMessage("Seleciona e copia a ligação manualmente."));
          }}>Copiar ligação</button>
          <button type="button" className="button button-secondary" onClick={() => setAccessLink("")}>Fechar</button>
        </div>
      </ActionDialog>}

      {draft && (
        <ActionDialog label={draft.id ? "Editar utilizador" : "Convidar utilizador"} onClose={() => { if (!busy) setDraft(null); }}>
        <form className="panel form-panel staff-user-form" onSubmit={(event) => void saveUser(event)}>
          <div className="panel-heading"><div><p className="eyebrow">{draft.id ? "Editar conta" : "Novo acesso"}</p><h2>{draft.id ? "Dados e permissões" : "Criar conta"}</h2></div><button type="button" className="text-button" disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
          <div className="form-grid">
            <label className="field-wide">Nome completo<input value={draft.full_name} onChange={(event) => setDraft({ ...draft, full_name: event.target.value })} maxLength={120} required /></label>
            <label className="field-wide">Email de acesso<input type="email" autoComplete="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} maxLength={254} required /></label>
            {draft.id && <p className="field-help field-wide">Se mudares o email, o Supabase envia uma confirmação para o novo endereço antes de o usar para iniciar sessão.</p>}
            <label className="field-wide">Função
              <select value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as StaffRole, team_season_ids: ["coach", "coordinator"].includes(event.target.value) ? draft.team_season_ids : [] })}>
                {editableRoles.map(({ role }) => <option value={role} key={role}>{staffRoleLabel(role)}</option>)}
              </select>
            </label>
            {["coach", "coordinator"].includes(draft.role) && <fieldset className="field-wide staff-team-picker"><legend>Equipas e épocas atribuídas</legend>
              {teamOptions.length === 0 ? <p className="privacy-hint">Ainda não existem equipas para atribuir.</p> : teamOptions.map((team) => (
                <label key={team.id}><input type="checkbox" checked={draft.team_season_ids.includes(team.id)} onChange={(event) => setDraft({ ...draft, team_season_ids: event.target.checked ? [...draft.team_season_ids, team.id] : draft.team_season_ids.filter((id) => id !== team.id) })} />{team.label}</label>
              ))}
            </fieldset>}
          </div>
          {!draft.id && <p className="privacy-hint">A ligação de ativação é enviada por email quando o serviço de envio está configurado.</p>}
          <p className="privacy-hint">Depois de guardar, usa o separador Acessos por área para configurar as áreas de treinadores e coordenadores.</p>
          <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : draft.id ? "Guardar alterações" : "Criar conta"}</button>
        </form>
        </ActionDialog>
      )}

      <section className="panel form-panel user-list-panel">
        <div className="panel-heading"><div><p className="eyebrow">Contas do clube</p><h2>Utilizadores internos</h2></div><span className="count-pill">{users.length}</span></div>
        <label className="staff-search">Pesquisar<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome, email, ID ou função" /></label>
        {loading ? <div className="center-inline"><span className="loader" />A carregar contas…</div> : visibleUsers.length === 0 ? (
          <div className="empty-state"><strong>{users.length ? "Sem resultados" : "Ainda não há contas internas"}</strong><span>{users.length ? "Experimenta outro nome ou email." : "Cria contas individuais para direção, secretaria, conselho fiscal, coordenadores e treinadores."}</span></div>
        ) : <div className="staff-users-list">{visibleUsers.map((user) => (
          <article className={user.is_active ? "staff-user-card" : "staff-user-card is-inactive"} key={user.id}>
            <div className="staff-user-copy"><div className="staff-user-title"><strong>{user.full_name}</strong><span className={user.is_active ? "staff-account-status active" : "staff-account-status"}>{user.is_active ? "Ativa" : "Desativada"}</span></div><small>{staffRoleLabel(user.role)} · {user.email}</small><small>ID do clube: {user.login_code || "A gerar"}{user.last_sign_in_at ? ` · Último acesso ${new Date(user.last_sign_in_at).toLocaleDateString("pt-PT")}` : " · Ainda sem sessão"}</small>{user.team_season_ids.length > 0 && <small>Equipas: {user.team_season_ids.map((id) => teamOptions.find((team) => team.id === id)?.label ?? "Equipa").join(", ")}</small>}{["coach", "coordinator"].includes(user.role) && <small>Áreas: {staffAreas.filter((area) => user.areas?.includes(area.id)).map((area) => area.label).join(", ") || "Sem acesso"}</small>}</div>
            <div className="staff-user-actions"><button className="button button-secondary button-small" disabled={busy} onClick={() => startEdit(user)}>Editar</button><button className="button button-secondary button-small" disabled={busy || !user.is_active} onClick={() => void createAccessLink(user)}>Gerar ligação de acesso</button><button className="button button-secondary button-small" disabled={busy || !user.is_active} onClick={() => void sendPasswordReset(user)}>Redefinir acesso</button><button className={user.is_active ? "button button-danger button-small" : "button button-primary button-small"} disabled={busy} onClick={() => void setActive(user, !user.is_active)}>{user.is_active ? "Bloquear" : "Reativar"}</button></div>
          </article>
        ))}</div>}
      </section>
    </div>
  );
}
