import BirthdayNotifications from "./BirthdayNotifications";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { calculatePlayedSeconds, formatPlayedMinutes } from "./domain/minutes.js";
import { isUpcomingMatch, lisbonDay } from "./domain/upcoming-matches";
import {
  flushQueuedMatchEvents,
  queueMatchEvent,
  readQueuedMatchEvents,
  removeQueuedMatchEvent,
  updateQueuedMatchEvent,
  type OfflineMatchEvent,
} from "./lib/offline-events";
import { readLocalCache, removeLocalCache, writeLocalCache } from "./lib/offline-cache";
import { clearOfflineData, signOutAndClearOfflineData } from "./lib/session-cleanup";
import { supabase, finishAuthCallback, confirmPasswordCallback } from "./lib/supabase";
import EvolutionView, { type EvolutionTeamSeason } from "./EvolutionView";
import ClubManagementView from "./ClubManagementView";
import SensitiveAccessView from "./SensitiveAccessView";
import SensitiveStaffView from "./SensitiveStaffView";
import TrainingPlanningView from "./TrainingPlanningView";
import { downloadSquadPdf, type SquadDocument } from "./domain/squad-document";
import { createPortal } from "react-dom";
import UserManagementView from "./UserManagementView";
import StaffAreaAccessView from "./StaffAreaAccessView";
import DirectionDashboard from "./DirectionDashboard";
import CoachDashboard from "./CoachDashboard";
import NavigationIcon from "./NavigationIcon";
import AthleteMatchHistory from "./AthleteMatchHistory";
import { canCallPlayer } from "./domain/quick-search.js";
import { resolveMatchScore } from "./domain/match-score.js";
import { prepareMatchEventCorrection } from "./domain/match-event-correction.js";
import StaffQuickTools from "./StaffQuickTools";
import ClubCalendarView from "./ClubCalendarView";
import MarketingView from "./MarketingView";
import ActionDialog from "./ActionDialog";
import TrainingRsvpPage, { trainingRsvpParams } from "./TrainingRsvp";
import SelectMenu from "./SelectMenu";
import ClubCalendarEvents from "./ClubCalendarEvents";
import type { Fixture } from "./domain/club-calendar";
import { staffRoleLabel } from "./domain/staff-access.js";
import { allStaffAreas, type StaffArea } from "./domain/staff-areas";

type StaffRole = "admin" | "secretary" | "fiscal" | "coordinator" | "coach" | "health_staff" | "wellbeing_staff";

type Profile = {
  id: string;
  club_id: string;
  full_name: string;
  role: StaffRole;
  login_code: string;
  is_active: boolean;
  areas?: StaffArea[];
};
type ClubProfile = Profile;

type TeamSeason = {
  id: string;
  team_id: string;
  season_id: string;
  teams: { name: string; category?: string } | null;
  seasons: { name: string; starts_on: string; ends_on: string } | null;
};

type TeamSeasonJoin = {
  id: string;
  team_id: string;
  season_id: string;
  teams: { name: string; category?: string } | { name: string; category?: string }[] | null;
  seasons: { name: string; starts_on: string; ends_on: string } | { name: string; starts_on: string; ends_on: string }[] | null;
};

type Registration = {
  id: string;
  shirt_number: number | null;
  position: string | null;
  active: boolean;
  injured: boolean;
  federation_number?: string | null;
  federation_status?: "pending" | "active" | "expired" | "suspended";
  registration_expires_on?: string | null;
  medical_exam_expires_on?: string | null;
  availability: AvailabilitySummary | null;
  athlete: { id?: string; full_name: string } | null;
};

type AthleteProfileRecord = {
  id: string;
  full_name: string;
  date_of_birth: string | null;
  phone: string | null;
  email: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  guardian_email: string | null;
};
type AthleteDocument = {
  id: string;
  registration_id: string;
  file_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_type: "registration" | "medical" | "identity" | "consent" | "insurance" | "other";
  expires_on: string | null;
  created_at: string;
};
type AthleteDevelopmentRecord = {
  id: string;
  registration_id: string;
  entry_date: string;
  focus: "technical" | "tactical" | "physical" | "attitude" | "goal";
  observation: string;
  created_by: string;
  created_at: string;
};
type AthleteProgress = {
  present: number;
  attendanceMarked: number;
  callups: number;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  technicalAverage: number | null;
  tacticalAverage: number | null;
};

type AvailabilitySummary = {
  status: "available" | "restricted" | "unavailable";
  coach_restriction: string | null;
  valid_until: string | null;
};

type RegistrationJoin = Omit<Registration, "athlete"> & {
  athlete: { id?: string; full_name: string } | { id?: string; full_name: string }[] | null;
  availability: AvailabilitySummary | AvailabilitySummary[] | null;
};

type TrainingSession = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  venue: string | null;
};

type MatchRecord = {
  id: string;
  opponent: string;
  is_home: boolean;
  kickoff_at: string;
  kickoff_time_confirmed?: boolean;
  venue: string | null;
  meeting_point: string | null;
  arrival_at: string | null;
  equipment_note: string | null;
  period_count: number;
  period_length_minutes: number;
  actual_duration_seconds: number | null;
  status: "scheduled" | "live" | "finished";
  home_score: number;
  away_score: number;
};

type MatchEventRecord = {
  id: string;
  sequence_number: number;
  elapsed_seconds: number;
  event_type: OfflineMatchEvent["eventType"];
  athlete_registration_id: string | null;
  related_registration_id: string | null;
  note: string | null;
  queuedAt?: string;
};

type SquadRecord = {
  registration_id: string;
  squad_role: "called_up" | "starter" | "substitute";
  is_captain: boolean;
};

function toOfflineRegistration(registration: Registration): Registration {
  const unavailable = registration.injured
    || (registration.availability !== null && registration.availability.status !== "available");
  return {
    ...registration,
    injured: false,
    federation_number: null,
    federation_status: undefined,
    registration_expires_on: null,
    medical_exam_expires_on: null,
    availability: unavailable
      ? { status: "unavailable", coach_restriction: null, valid_until: null }
      : registration.availability
        ? { status: "available", coach_restriction: null, valid_until: null }
        : null,
  };
}

function cacheMatchData(matchId: string, events: MatchEventRecord[], squad: SquadRecord[]): void {
  writeLocalCache("gd-match-data-" + matchId, {
    events: events.map((event) => ({ ...event, note: null })),
    squad,
  });
}

type TabId = "home" | "plantel" | "agenda" | "treinos" | "jogos" | "evolucao" | "clube" | "staff" | "calendario" | "marketing";
type TrainingRequest = { sessionId?: string; startsAt?: string; action?: "details" | "confirmations" };

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: "home", label: "Início", icon: "⌂" },
  { id: "plantel", label: "Plantel", icon: "♟" },
  { id: "agenda", label: "Calendário", icon: "▦" },
  { id: "treinos", label: "Treinos", icon: "▣" },
  { id: "jogos", label: "Jogos", icon: "◉" },
  { id: "evolucao", label: "Evolução", icon: "↗" },
  { id: "clube", label: "Clube", icon: "♧" },
  { id: "marketing", label: "Marketing", icon: "▧" },
  { id: "staff", label: "Equipa técnica", icon: "♙" },
];

export default function App() {
  if (!supabase) return <SetupScreen />;
  const rsvp = trainingRsvpParams();
  if (rsvp) return <TrainingRsvpPage client={supabase} token={rsvp.token} code={rsvp.code} />;
  return <ConnectedApp client={supabase} />;
}

function SetupScreen() {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
        <p className="eyebrow">GD Gémeos · Gestão desportiva</p>
        <h1>Preparar a ligação ao clube</h1>
        <p className="muted">
          A aplicação está pronta para ligar ao Supabase. Cria o ficheiro <strong>.env</strong> a
          partir do <strong>.env.example</strong> e preenche o URL do projeto e a chave pública.
        </p>
        <div className="setup-list">
          <span>1</span><p>Aplicar a migração da base de dados em <strong>supabase/migrations</strong>.</p>
          <span>2</span><p>Configurar as duas contas da direção e as duas dos treinadores.</p>
          <span>3</span><p>Atribuir os treinadores às respetivas equipas.</p>
        </div>
        <p className="setup-note">
          A chave de serviço do Supabase nunca deve ser colocada neste ficheiro nem no browser.
        </p>
      </div>
    </main>
  );
}

function ConnectedApp({ client }: { client: SupabaseClient<any> }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordSetup, setPasswordSetup] = useState(false);
  const [callbackError, setCallbackError] = useState(false);
  const [confirmActivation, setConfirmActivation] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      const callback = await finishAuthCallback(client);
      if (!active) return;
      if (callback === "confirm") setConfirmActivation(true);
      if (callback === "password") setPasswordSetup(true);
      if (callback === "expired") setCallbackError(true);
      const { data: sessionData } = await client.auth.getSession();
      if (!active) return;
      setSession(sessionData.session);
      setLoading(false);
      const { data } = client.auth.onAuthStateChange((event, nextSession) => {
        setSession(nextSession);
        if (event === "SIGNED_IN") setCallbackError(false);
        if (event === "PASSWORD_RECOVERY") setPasswordSetup(true);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    })();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [client]);

  async function confirmActivationLink() {
    if (confirming) return;
    setConfirming(true);
    const result = await confirmPasswordCallback(client);
    setConfirming(false);
    setConfirmActivation(false);
    if (result === "password") setPasswordSetup(true);
    else setCallbackError(true);
  }

  if (loading) {
    return <main className="center-state"><span className="loader" />A carregar a sessão…</main>;
  }
  if (confirmActivation) return <main className="setup-page"><section className="login-card password-setup-card">
    <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
    <p className="eyebrow">Acesso individual · GD Gémeos</p>
    <h2>Confirmar ligação de acesso</h2>
    <p className="muted">Continua para validar a ligação e definir a tua palavra-passe.</p>
    <button type="button" className="button button-primary button-full" disabled={confirming} onClick={() => void confirmActivationLink()}>{confirming ? "A validar…" : "Continuar"}</button>
  </section></main>;
  if (passwordSetup) return <PasswordSetupScreen client={client} />;
  if (!session || callbackError) return <LoginScreen client={client} callbackError={callbackError} />;
  return <SignedInApp client={client} session={session} />;
}

function LoginScreen({ client, callbackError = false }: { client: SupabaseClient<any>; callbackError?: boolean }) {
  const [loginMode, setLoginMode] = useState<"email" | "club-code">("email");
  const [loginCode, setLoginCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(callbackError ? "A ligação de convite ou recuperação expirou ou já foi utilizada. Pede à direção uma nova ligação." : "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    let sessionError: { message: string } | null = null;
    if (loginMode === "email") {
      const { error: signInError } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      sessionError = signInError;
    } else {
      const { data, error: authError } = await client.functions.invoke("login-with-club-code", {
        body: { login_code: loginCode.trim().toUpperCase(), password },
      });
      if (authError || !data?.access_token || !data?.refresh_token) {
        setBusy(false);
        setError("Não foi possível iniciar sessão. Confirma o ID do clube e a palavra-passe.");
        return;
      }
      const { error } = await client.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
      sessionError = error;
    }
    setBusy(false);
    if (sessionError) setError("Não foi possível iniciar sessão. Confirma os dados de acesso.");
  }

  async function sendPasswordRecovery() {
    if (!email.trim()) {
      setError("Indica primeiro o email da conta.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    const { error: recoveryError } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: "https://gd-gemeos.vercel.app/",
    });
    setBusy(false);
    if (recoveryError) {
      setError("Não foi possível pedir a recuperação. Confirma o email ou tenta novamente mais tarde.");
      return;
    }
    setNotice("Se existir uma conta ativa com este email, receberás uma ligação para redefinir a palavra-passe.");
  }

  return (
    <main className="login-page">
      <div className="login-brand">
        <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
        <p className="eyebrow">GD Gémeos · Gestão desportiva</p>
        <h1>As equipas, sempre à mão.</h1>
        <p>Treinos, presenças e jogos num só lugar.</p>
      </div>
      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <h2>Iniciar sessão</h2>
        <div className="segmented-control login-modes" role="tablist" aria-label="Método de acesso">
          <button type="button" className={loginMode === "email" ? "selected" : ""} onClick={() => { setLoginMode("email"); setError(""); }}>Email</button>
          <button type="button" className={loginMode === "club-code" ? "selected" : ""} onClick={() => { setLoginMode("club-code"); setError(""); }}>Código do clube</button>
        </div>
        {loginMode === "email" ? <label>Email<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label> : <label>ID do clube<input type="text" autoComplete="username" autoCapitalize="characters" placeholder="GG001" value={loginCode} onChange={(event) => setLoginCode(event.target.value.toUpperCase())} required /></label>}
        <label>
          Palavra-passe
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="notice-banner" role="status">{notice}</p>}
        <button className="button button-primary button-full" disabled={busy}>
          {busy ? "A validar…" : "Entrar"}
        </button>
        {loginMode === "email" ? <button type="button" className="text-button login-recovery" disabled={busy} onClick={() => void sendPasswordRecovery()}>Esqueci-me da palavra-passe</button> : <p className="form-hint">O ID é atribuído pela direção do clube.</p>}
      </form>
    </main>
  );
}

function PasswordSetupScreen({ client }: { client: SupabaseClient<any> }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (password.length < 8) { setError("A palavra-passe deve ter pelo menos 8 caracteres."); return; }
    if (password !== confirmation) { setError("As palavras-passe não coincidem."); return; }
    setBusy(true);
    const { error: updateError } = await client.auth.updateUser({ password });
    setBusy(false);
    if (updateError) { setError("A ligação expirou ou já foi utilizada. Pede à direção para enviar outra."); return; }
    setSaved(true);
  }

  function continueToApp() {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    window.location.reload();
  }

  return <main className="setup-page"><form className="login-card password-setup-card" onSubmit={(event) => void savePassword(event)}>
    <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
    <p className="eyebrow">Acesso individual · GD Gémeos</p>
    <h2>{saved ? "Acesso preparado" : "Define a tua palavra-passe"}</h2>
    {saved ? <><p className="muted">A palavra-passe foi guardada. Já podes entrar na área da tua função.</p><button type="button" className="button button-primary button-full" onClick={continueToApp}>Continuar</button></> : <>
      <label>Nova palavra-passe<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /></label>
      <label>Confirmar palavra-passe<input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} required /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary button-full" disabled={busy}>{busy ? "A guardar…" : "Guardar palavra-passe"}</button>
    </>}
  </form></main>;
}

function SignedInApp({ client, session }: { client: SupabaseClient<any>; session: Session }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [teamSeasons, setTeamSeasons] = useState<TeamSeason[]>([]);
  const [selectedTeamSeasonId, setSelectedTeamSeasonId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offlineContext, setOfflineContext] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadContext() {
      setLoading(true);
      setError("");
      const restoreCachedContext = () => {
        if (navigator.onLine) return false;
        const cached = readLocalCache<{ profile: Profile; teamSeasons: TeamSeason[] }>(
          "gd-context-" + session.user.id,
        );
        if (!cached || cached.profile.id !== session.user.id || !cached.profile.is_active || cached.teamSeasons.length === 0
          || cached.profile.role !== "admin") return false;
        setProfile(cached.profile);
        setTeamSeasons(cached.teamSeasons);
        setSelectedTeamSeasonId(cached.teamSeasons[0].id);
        setOfflineContext(true);
        setLoading(false);
        return true;
      };
      const { data: profileData, error: profileError } = await client
        .from("profiles")
        .select("id, club_id, full_name, role, login_code, is_active")
        .eq("id", session.user.id)
        .maybeSingle();
      if (profileError || !profileData) {
        if (restoreCachedContext()) return;
        if (active) {
          setError("Esta conta ainda não está associada ao GD Gémeos. Pede à direção para concluir a configuração.");
          setLoading(false);
        }
        return;
      }

      const currentProfile = profileData as Profile;
      if (["coach", "coordinator"].includes(currentProfile.role)) {
        const { data: permissions, error: permissionsError } = await client
          .from("staff_area_permissions").select("areas").eq("profile_id", currentProfile.id).maybeSingle();
        if (permissionsError) {
          if (active) {
            setError("Não foi possível verificar os acessos desta conta. Volta a iniciar sessão.");
            setLoading(false);
          }
          return;
        }
        currentProfile.areas = permissions?.areas ?? [];
      }
      if (!currentProfile.is_active) {
        if (active) {
          setError("Esta conta está desativada. Contacta a direção do clube.");
          setLoading(false);
        }
        await clearOfflineData();
        await client.auth.signOut();
        return;
      }
      if (["secretary", "fiscal"].includes(currentProfile.role)) {
        if (active) {
          setProfile(currentProfile);
          setTeamSeasons([]);
          setOfflineContext(false);
          setLoading(false);
        }
        return;
      }
      const teamQuery = client
        .from("team_seasons")
        .select("id, team_id, season_id, teams(name, category), seasons(name, starts_on, ends_on)")
        .order("created_at");
      const { data: teamData, error: teamError } = await teamQuery;
      if (teamError) {
        if (restoreCachedContext()) return;
        if (active) {
          setError("Não foi possível carregar as equipas atribuídas a esta conta.");
          setLoading(false);
        }
        return;
      }

      if (active) {
        setProfile(currentProfile);
        const availableTeams = ((teamData ?? []) as unknown as TeamSeasonJoin[]).map((item) => ({
          id: item.id,
          team_id: item.team_id,
          season_id: item.season_id,
        teams: Array.isArray(item.teams) ? item.teams[0] ?? null : item.teams,
          seasons: Array.isArray(item.seasons) ? item.seasons[0] ?? null : item.seasons,
        }));
        const savedProfile = currentProfile;
        writeLocalCache("gd-context-" + session.user.id, { profile: savedProfile, teamSeasons: availableTeams });
        setOfflineContext(false);
        setTeamSeasons(availableTeams);
        setSelectedTeamSeasonId((current) =>
          availableTeams.some((item) => item.id === current) ? current : availableTeams[0]?.id ?? "",
        );
        setLoading(false);
      }
    }

    void loadContext();
    return () => {
      active = false;
    };
  }, [client, session.user.id]);

  function addCreatedTeamSeason(newTeamSeason: EvolutionTeamSeason) {
    setTeamSeasons((current) => {
      const next = current.some((item) => item.id === newTeamSeason.id) ? current : [...current, newTeamSeason];
      if (profile) writeLocalCache("gd-context-" + session.user.id, { profile, teamSeasons: next });
      return next;
    });
  }

  function addTeamAndSelect(newTeamSeason: EvolutionTeamSeason) {
    addCreatedTeamSeason(newTeamSeason);
    setSelectedTeamSeasonId(newTeamSeason.id);
  }

  function removeTeamFromContext(teamId: string) {
    const next = teamSeasons.filter((item) => item.team_id !== teamId);
    setTeamSeasons(next);
    if (profile) writeLocalCache("gd-context-" + session.user.id, { profile, teamSeasons: next });
    if (!next.some((item) => item.id === selectedTeamSeasonId)) setSelectedTeamSeasonId(next[0]?.id ?? "");
  }

  if (loading) {
    return <main className="center-state"><span className="loader" />A carregar os dados do clube…</main>;
  }
  if (error || !profile) {
    return (
      <main className="center-state">
        <div className="message-card">
          <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
          <h1>Configuração da conta</h1>
          <p>{error || "Não foi possível carregar o perfil."}</p>
          <button className="button button-secondary" onClick={() => void signOutAndClearOfflineData(client)}>
            Terminar sessão
          </button>
        </div>
      </main>
    );
  }
  if (profile.role === "secretary" || profile.role === "fiscal") {
    return <StaffOnlyApp client={client} profile={profile} mode={profile.role} />;
  }
  if (profile.role === "health_staff" || profile.role === "wellbeing_staff") {
    if (teamSeasons.length === 0) {
      return <main className="center-state"><div className="message-card"><h1>Sem equipa atribuída</h1><p>A direção ainda não associou esta conta a uma equipa nesta época.</p><button className="button button-secondary" onClick={() => void signOutAndClearOfflineData(client)}>Terminar sessão</button></div></main>;
    }
    return <SensitiveStaffView client={client} profile={profile} teamSeasons={teamSeasons} />;
  }
  if (teamSeasons.length === 0) {
    if (profile.role === "admin") {
      return <main className="page-content"><section className="panel form-panel"><p className="muted">Não há equipas ativas. Cria uma equipa abaixo para voltar à aplicação.</p><button type="button" className="button button-secondary button-small" onClick={() => void client.auth.signOut()}>Terminar sessão</button></section><ClubManagementView client={client} clubId={profile.club_id} profileId={profile.id} teamSeasons={[]} onTeamSeasonCreated={addTeamAndSelect} onTeamSeasonDeleted={removeTeamFromContext} accessMode="admin" /></main>;
    }
    return (
      <main className="center-state">
        <div className="message-card">
          <div className="brand-mark"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
          <h1>Sem equipa atribuída</h1>
          <p>A direção ainda não associou esta conta a uma equipa nesta época.</p>
          <button className="button button-secondary" onClick={() => void signOutAndClearOfflineData(client)}>
            Terminar sessão
          </button>
        </div>
      </main>
    );
  }

  const activeTeam = teamSeasons.find((item) => item.id === selectedTeamSeasonId) ?? teamSeasons[0];
  return (
    <ClubApp
      client={client}
      session={session}
      profile={profile as ClubProfile}
      teamSeasons={teamSeasons}
      teamSeason={activeTeam}
      offlineContext={offlineContext}
      onTeamSeasonChange={setSelectedTeamSeasonId}
      onSeasonCreated={addCreatedTeamSeason}
      onTeamSeasonCreated={addTeamAndSelect}
      onTeamSeasonDeleted={removeTeamFromContext}
    />
  );
}

function StaffOnlyApp({ client, profile, mode }: {
  client: SupabaseClient<any>;
  profile: Profile;
  mode: "secretary" | "fiscal";
}) {
  const label = staffRoleLabel(mode);
  const [notificationSection, setNotificationSection] = useState<"socios" | "quotas" | undefined>();
  return (
    <div className="app-shell staff-only-shell">
      <aside className="sidebar">
        <div className="brand-lockup"><div className="brand-mark brand-mark-small"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div><div><strong>GD Gémeos</strong><small>Gestão do clube</small></div></div>
        <nav className="side-nav" aria-label="Navegação principal"><span className="nav-item active"><span className="nav-icon">{mode === "fiscal" ? "▤" : "♧"}</span>{mode === "fiscal" ? "Auditoria financeira" : "Gestão administrativa"}</span></nav>
        <div className="sidebar-bottom"><span className="season-pill">{label}</span><div className="user-card"><div className="avatar">{initials(profile.full_name)}</div><div className="user-name"><strong>{profile.full_name}</strong><small>{label}</small></div><button className="icon-button" title="Terminar sessão" onClick={() => void signOutAndClearOfflineData(client)}>↗</button></div></div>
      </aside>
      <div className="main-column">
        <header className="topbar"><div className="mobile-brand"><div className="brand-mark brand-mark-small"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div><strong>GD Gémeos</strong></div><div className="topbar-context">{label}</div><div className="topbar-actions"><BirthdayNotifications client={client} clubId={profile.club_id} userId={profile.id}
          onOpen={mode === "secretary" ? (_destination, _teamId, sourceId) => setNotificationSection(sourceId ? "quotas" : "socios") : undefined} /><div className="connection-status"><span className={navigator.onLine ? "status-dot online" : "status-dot offline"} />{navigator.onLine ? "Ligado" : "Sem ligação"}</div></div></header>
        <main className="page-content">
          {mode === "secretary" ? <ClubManagementView client={client} clubId={profile.club_id} profileId={profile.id} teamSeasons={[]} onTeamSeasonCreated={() => undefined} accessMode="secretary" notificationSection={notificationSection} onNotificationSectionOpened={() => setNotificationSection(undefined)} /> : <FiscalFinanceView client={client} clubId={profile.club_id} />}
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Navegação principal"><span className="bottom-nav-item active"><span>{mode === "fiscal" ? "▤" : "♧"}</span><small>{mode === "fiscal" ? "Finanças" : "Gestão"}</small></span></nav>
    </div>
  );
}

function FiscalFinanceView({ client, clubId }: { client: SupabaseClient<any>; clubId: string }) {
  const [dues, setDues] = useState<{ id: string; amount: number; due_date: string }[]>([]);
  const [payments, setPayments] = useState<{ id: string; amount: number; paid_at: string }[]>([]);
  const [expenses, setExpenses] = useState<{ id: string; amount: number; incurred_on: string; paid_at: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      client.from("membership_dues").select("id, amount, due_date").eq("club_id", clubId).order("due_date", { ascending: false }),
      client.from("member_payments").select("id, amount, paid_at").eq("club_id", clubId).order("paid_at", { ascending: false }),
      client.from("club_expenses").select("id, amount, incurred_on, paid_at").eq("club_id", clubId).order("incurred_on", { ascending: false }),
    ]).then(([duesResult, paymentsResult, expensesResult]) => {
      if (!active) return;
      if (duesResult.error || paymentsResult.error || expensesResult.error) setError("Não foi possível carregar todos os totais financeiros.");
      setDues((duesResult.data ?? []).map((item: any) => ({ ...item, amount: Number(item.amount) })));
      setPayments((paymentsResult.data ?? []).map((item: any) => ({ ...item, amount: Number(item.amount) })));
      setExpenses((expensesResult.data ?? []).map((item: any) => ({ ...item, amount: Number(item.amount) })));
      setLoading(false);
    });
    return () => { active = false; };
  }, [client, clubId]);

  const totalDues = dues.reduce((sum, item) => sum + item.amount, 0);
  const totalReceived = payments.reduce((sum, item) => sum + item.amount, 0);
  const totalPending = Math.max(totalDues - totalReceived, 0);
  const totalExpenses = expenses.reduce((sum, item) => sum + item.amount, 0);
  const currency = (amount: number) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(amount);
  return <div className="page-stack fiscal-view">
    <div className="page-title-row"><div><p className="eyebrow">Conselho Fiscal · consulta</p><h1>Auditoria financeira</h1><p className="muted">Resumo de quotas, pagamentos e despesas. Os dados pessoais dos sócios não são apresentados.</p></div></div>
    {error && <div className="notice-banner" role="status">{error}</div>}
    {loading ? <div className="center-inline"><span className="loader" />A carregar totais…</div> : <>
      <section className="stats-grid fiscal-stats"><article className="stat-card"><div className="stat-card-top">Quotas registadas<span className="stat-icon">€</span></div><strong>{currency(totalDues)}</strong><small>{dues.length} registos</small></article><article className="stat-card"><div className="stat-card-top">Pagamentos recebidos<span className="stat-icon">↙</span></div><strong>{currency(totalReceived)}</strong><small>{payments.length} movimentos</small></article><article className="stat-card"><div className="stat-card-top">Por receber<span className="stat-icon">○</span></div><strong>{currency(totalPending)}</strong><small>Total de quotas menos pagamentos</small></article><article className="stat-card"><div className="stat-card-top">Despesas registadas<span className="stat-icon">↗</span></div><strong>{currency(totalExpenses)}</strong><small>{expenses.length} movimentos</small></article></section>
      <section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Movimentos recentes</p><h2>Últimos lançamentos</h2></div></div><div className="club-due-list">{[
        ...payments.slice(0, 8).map((item) => ({ id: `p-${item.id}`, label: "Pagamento recebido", date: item.paid_at, amount: item.amount, signed: 1 })),
        ...expenses.slice(0, 8).map((item) => ({ id: `e-${item.id}`, label: "Despesa registada", date: item.incurred_on, amount: item.amount, signed: -1 })),
      ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((item) => <article className="club-due-row" key={item.id}><div className="club-member-copy"><strong>{item.label}</strong><small>{new Date(`${item.date}T12:00:00`).toLocaleDateString("pt-PT")}</small></div><strong className="fiscal-amount">{item.signed < 0 ? "−" : "+"}{currency(item.amount)}</strong></article>)}</div></section>
    </>}
  </div>;
}

function ClubApp({
  client,
  session,
  profile,
  teamSeasons,
  teamSeason,
  offlineContext,
  onTeamSeasonChange,
  onSeasonCreated,
  onTeamSeasonCreated,
  onTeamSeasonDeleted,
}: {
  client: SupabaseClient<any>;
  session: Session;
  profile: ClubProfile;
  teamSeasons: TeamSeason[];
  teamSeason: TeamSeason;
  offlineContext: boolean;
  onTeamSeasonChange: (id: string) => void;
  onSeasonCreated: (season: EvolutionTeamSeason) => void;
  onTeamSeasonCreated: (teamSeason: EvolutionTeamSeason) => void;
  onTeamSeasonDeleted: (teamId: string) => void;
}) {
  const [tab, setTab] = useState<TabId>(() => new URLSearchParams(window.location.search).has("canva") && profile.role === "admin" ? "marketing" : "home");
  const [clubDeadlinesRequest, setClubDeadlinesRequest] = useState(false);
  const [notificationSection, setNotificationSection] = useState<"socios" | "quotas" | undefined>();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setMobileMenuOpen(false);
  }, [tab]);
  const [trainingRequest, setTrainingRequest] = useState<TrainingRequest | null>(null);
  const [fixtureRequest, setFixtureRequest] = useState<Fixture | null>(null);
  const [matchRequest, setMatchRequest] = useState<string | null>(null);
  const [rosterRequest, setRosterRequest] = useState<string | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [trainings, setTrainings] = useState<TrainingSession[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const loadedTeam = useRef("");
  const [loadingData, setLoadingData] = useState(true);
  const [reloadCounter, setReloadCounter] = useState(0);
  const [notice, setNotice] = useState(offlineContext ? "Sem ligação. A mostrar dados guardados neste dispositivo." : "");

  useEffect(() => {
    let active = true;
    async function loadData() {
      setLoadingData(true);
      if (loadedTeam.current !== teamSeason.id) {
        loadedTeam.current = teamSeason.id;
        setRegistrations([]); setTrainings([]); setMatches([]);
      }
      const allowed = profile.role === "admin" ? allStaffAreas : profile.areas ?? [];
      const empty = Promise.resolve({ data: [], error: null });
      const [rosterResult, trainingResult, matchResult] = await Promise.all([
        allowed.length ? client
          .from("registrations")
          .select("id, shirt_number, position, active, injured, federation_number, federation_status, registration_expires_on, medical_exam_expires_on, athlete:athletes(id, full_name), availability:athlete_availability(status, coach_restriction, valid_until)")
          .eq("team_season_id", teamSeason.id)
          .eq("active", true)
          .order("shirt_number", { ascending: true, nullsFirst: false }) : empty,
        allowed.includes("training") ? client
          .from("training_sessions")
          .select("id, title, starts_at, ends_at, venue")
          .eq("team_season_id", teamSeason.id)
          .order("starts_at", { ascending: true }) : empty,
        allowed.includes("matches") ? client
          .from("matches")
          .select("id, opponent, is_home, kickoff_at, kickoff_time_confirmed, venue, meeting_point, arrival_at, equipment_note, period_count, period_length_minutes, actual_duration_seconds, status, home_score, away_score")
          .eq("team_season_id", teamSeason.id)
          .order("kickoff_at", { ascending: true }) : empty,
      ]);

      if (!active) return;
      const errors = [rosterResult.error, trainingResult.error, matchResult.error].filter(Boolean);
      if (errors.length > 0 && !navigator.onLine && allowed.length === allStaffAreas.length) {
        const cached = readLocalCache<{
          registrations: Registration[];
          trainings: TrainingSession[];
          matches: MatchRecord[];
        }>("gd-team-data-" + teamSeason.id);
        if (cached) {
          setRegistrations(cached.registrations.map((item) => ({ ...item, injured: item.injured ?? false, availability: item.availability ?? null })));
          setTrainings(cached.trainings);
          setMatches(cached.matches);
          setNotice("Sem ligação. A mostrar a última versão guardada neste dispositivo.");
          setLoadingData(false);
          return;
        }
      }
      if (errors.length > 0) setNotice("Alguns dados não foram atualizados. Tenta atualizar novamente.");
      else setNotice("");
      const rosterRows = (rosterResult.data ?? []) as unknown as RegistrationJoin[];
      const nextRegistrations = rosterRows.map((item) => ({
        ...item,
        injured: item.injured ?? false,
        availability: Array.isArray(item.availability) ? item.availability[0] ?? null : item.availability,
        athlete: Array.isArray(item.athlete) ? item.athlete[0] ?? null : item.athlete,
      }));
      const nextTrainings = (trainingResult.data ?? []) as TrainingSession[];
      const nextMatches = (matchResult.data ?? []) as MatchRecord[];
      if (!rosterResult.error) setRegistrations(nextRegistrations);
      if (!trainingResult.error) setTrainings(nextTrainings);
      if (!matchResult.error) setMatches(nextMatches);
      if (errors.length === 0 && allowed.length === allStaffAreas.length) {
        writeLocalCache("gd-team-data-" + teamSeason.id, {
          registrations: nextRegistrations.map(toOfflineRegistration),
          trainings: nextTrainings,
          matches: nextMatches,
        });
      }
      setLoadingData(false);
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [client, teamSeason.id, reloadCounter, profile.role, profile.areas]);

  const refresh = () => setReloadCounter((value) => value + 1);
  const areas = profile.role === "admin" ? allStaffAreas : profile.areas ?? [];
  const areaForTab: Partial<Record<TabId, StaffArea>> = { plantel: "roster", treinos: "training", jogos: "matches", evolucao: "evolution" };
  const visibleTabs = profile.role === "admin" ? tabs : tabs.filter((item) =>
    item.id !== "staff" && item.id !== "clube" && item.id !== "calendario" && item.id !== "marketing"
      && (item.id !== "agenda" || areas.includes("training") || areas.includes("matches"))
      && (!areaForTab[item.id] || areas.includes(areaForTab[item.id]!)));
  useEffect(() => {
    if (!visibleTabs.some((item) => item.id === tab)) setTab("home");
  }, [tab, visibleTabs]);
  const nextTraining = useMemo(
    () => trainings.find((item) => new Date(item.starts_at).getTime() >= Date.now()),
    [trainings],
  );
  const nextMatch = useMemo(
    () => matches.find((item) => item.status !== "finished" && new Date(item.kickoff_at).getTime() >= Date.now()),
    [matches],
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark brand-mark-small"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div>
          <div><strong>GD Gémeos</strong><small>Gestão da equipa</small></div>
        </div>
        <nav className="side-nav" aria-label="Navegação principal">
          {visibleTabs.map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "nav-item active" : "nav-item"}
              onClick={() => setTab(item.id)}
            >
              <span className={"nav-icon nav-color-" + item.id}><NavigationIcon name={item.id} /></span>{item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="season-pill">{teamSeason.seasons?.name ?? "Época"}</span>
          <div className="user-card">
            <div className="avatar">{initials(profile.full_name)}</div>
            <div className="user-name"><strong>{profile.full_name}</strong><small>{staffRoleLabel(profile.role)} · {profile.login_code || "ID pendente"}</small></div>
            <button className="icon-button" title="Terminar sessão" onClick={() => void signOutAndClearOfflineData(client)}>↗</button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark brand-mark-small"><img className="brand-logo-image app-brand-icon" src="/gd-app-icon-192.png" alt="Grupo Desportivo de Gémeos" /></div><strong>GD Gémeos</strong></div>
          <div className="topbar-context">
            {profile.role === "admin" && tab === "home" ? <span>Visão global do clube</span> : teamSeasons.length > 1 ? (
              <SelectMenu label="Escolher equipa e época" value={teamSeason.id} onChange={onTeamSeasonChange}
                options={teamSeasons.map(item => ({ value: item.id, label: `${item.teams?.name ?? "Equipa"} · ${item.seasons?.name ?? "Época"}` }))} />
            ) : (
              <span>{teamSeason.teams?.name ?? "Equipa"} <i>·</i> {teamSeason.seasons?.name ?? "Época"}</span>
            )}
          </div>
          <div className="topbar-actions">
            <BirthdayNotifications client={client} clubId={profile.club_id} userId={profile.id}
              onOpen={(destination, teamId, sourceId) => {
                if (teamId && teamId !== teamSeason.id) onTeamSeasonChange(teamId);
                if (destination === "deadlines" && profile.role === "admin") { setClubDeadlinesRequest(true); setTab("clube"); return; }
                if (destination === "club" && profile.role === "admin") { setNotificationSection(sourceId ? "quotas" : "socios"); setTab("clube"); return; }
                const target = ({ roster: "plantel", training: "treinos", matches: "jogos" } as const)[destination as "roster" | "training" | "matches"];
                if (!target || !visibleTabs.some(item => item.id === target)) return;
                if (sourceId && destination === "roster") setRosterRequest(sourceId);
                if (sourceId && destination === "training") setTrainingRequest({ sessionId: sourceId, action: "confirmations" });
                if (sourceId && destination === "matches") setMatchRequest(sourceId);
                setTab(target);
              }} />
            <div className="connection-status"><span className={navigator.onLine ? "status-dot online" : "status-dot offline"} />{navigator.onLine ? "Ligado" : "Sem ligação"}</div>
          </div>
        </header>

        <main className="page-content">
          <StaffQuickTools client={client} userId={profile.id} teams={teamSeasons} areas={areas} onOpen={(destination, teamId, eventId) => {
            if (!visibleTabs.some(item => item.id === destination)) return;
            if (teamId && teamId !== teamSeason.id) onTeamSeasonChange(teamId);
            if (destination === "plantel" && eventId) setRosterRequest(eventId);
            if (destination === "jogos" && eventId) setMatchRequest(eventId);
            if (destination === "treinos" && eventId) setTrainingRequest({ sessionId: eventId, action: "confirmations" });
            setTab(destination);
          }} />
          {notice && <div className="notice-banner" role="status">{notice}</div>}
          {loadingData ? (
            <div className="center-inline"><span className="loader" />A carregar os dados…</div>
          ) : (
            <>
              {tab === "home" && profile.role === "admin" && (
                <DirectionDashboard client={client} clubId={profile.club_id} teams={teamSeasons} onNavigate={(destination, teamId) => {
                  if (destination === "deadlines") { setClubDeadlinesRequest(true); setTab("clube"); return; }
                  if (teamId && teamId !== teamSeason.id) onTeamSeasonChange(teamId);
                  setTab(destination);
                }} />
              )}
              {tab === "home" && profile.role === "coach" && (
                <CoachDashboard client={client} name={profile.full_name} teams={teamSeasons} areas={areas} onNavigate={(destination, teamId, eventId) => {
                  if (!visibleTabs.some(item => item.id === destination)) return;
                  if (teamId && teamId !== teamSeason.id) onTeamSeasonChange(teamId);
                  if (destination === "treinos" && eventId) setTrainingRequest({ sessionId: eventId, action: "confirmations" });
                  if (destination === "jogos" && eventId) setMatchRequest(eventId);
                  setTab(destination);
                }} />
              )}
              {tab === "home" && profile.role !== "admin" && profile.role !== "coach" && (
                <HomeView
                  profile={profile}
                  teamName={teamSeason.teams?.name ?? "Equipa"}
                  rosterCount={registrations.length}
                  nextTraining={nextTraining}
                  nextMatch={nextMatch}
                  setTab={(next) => { if (visibleTabs.some((item) => item.id === next)) setTab(next); }}
                  availableTabs={visibleTabs.map((item) => item.id)}
                />
              )}
              {tab === "plantel" && areas.includes("roster") && (
                <RosterView
                  requestedId={rosterRequest}
                  onRequestHandled={() => setRosterRequest(null)}
                  client={client}
                  profileId={profile.id}
                  teamSeason={teamSeason}
                  registrations={registrations}
                  onCreated={refresh}
                  setNotice={setNotice}
                />
              )}
              {tab === "agenda" && (
                <AgendaView
                  client={client}
                  calendarTeams={teamSeasons}
                  calendarRevision={reloadCounter}
                  clubWide={profile.role === "admin"}
                  onOpenTeamEvent={(teamId, event) => {
                    onTeamSeasonChange(teamId);
                    if (event.kind === "training") {
                      setTrainingRequest({ sessionId: event.id });
                      setTab("treinos");
                    } else { setMatchRequest(event.id); setTab("jogos"); }
                  }}
                  teamSeason={teamSeason}
                  canCreateTraining={areas.includes("training")}
                  canManageMatches={areas.includes("matches")}
                  referenceTeams={profile.role === "admin" ? teamSeasons : undefined}
                  onPrepareMatch={(teamId, fixture) => {
                    onTeamSeasonChange(teamId);
                    setFixtureRequest(fixture);
                    setTab("jogos");
                  }}
                  onPrepareTraining={(teamId, startsAt) => {
                    onTeamSeasonChange(teamId);
                    setTrainingRequest({ startsAt });
                    setTab("treinos");
                  }}
                  onOpenTraining={(request) => { setTrainingRequest(request); setTab("treinos"); }}
                />
              )}
              {tab === "treinos" && areas.includes("training") && (
                <TrainingPlanningView
                  client={client}
                  profile={profile}
                  teamSeason={teamSeason}
                  registrations={registrations}
                  setNotice={setNotice}
                  onCreated={refresh}
                  request={trainingRequest}
                  onRequestHandled={() => setTrainingRequest(null)}
                />
              )}
              {tab === "jogos" && areas.includes("matches") && (
                <GamesView
                  matchRequest={matchRequest}
                  onMatchHandled={() => setMatchRequest(null)}
                  fixtureRequest={fixtureRequest}
                  onFixtureHandled={() => setFixtureRequest(null)}
                  client={client}
                  profile={profile}
                  session={session}
                  teamSeason={teamSeason}
                  registrations={registrations}
                  matches={matches}
                  onCreated={refresh}
                  setNotice={setNotice}
                />
              )}
              {tab === "evolucao" && areas.includes("evolution") && (
                <EvolutionView
                  client={client}
                  teamSeason={teamSeason}
                  teamSeasons={teamSeasons}
                  profile={profile}
                  matches={matches}
                  trainings={trainings}
                  onTeamSeasonChange={onTeamSeasonChange}
                  onSeasonCreated={onSeasonCreated}
                />
              )}
              {tab === "clube" && profile.role === "admin" && (
                <ClubManagementView client={client} clubId={profile.club_id} profileId={profile.id} teamSeasons={teamSeasons} onTeamSeasonCreated={onTeamSeasonCreated} onTeamSeasonDeleted={onTeamSeasonDeleted} accessMode="admin" notificationSection={notificationSection} onNotificationSectionOpened={() => setNotificationSection(undefined)} openDeadlines={clubDeadlinesRequest} onDeadlinesOpened={() => setClubDeadlinesRequest(false)} />
              )}
              {tab === "marketing" && profile.role === "admin" && <MarketingView client={client} clubId={profile.club_id} profileId={profile.id} teams={teamSeasons} />}
              {tab === "staff" && profile.role === "admin" && (
                <StaffView client={client} clubId={profile.club_id} profileId={profile.id} teamSeason={teamSeason} teamSeasons={teamSeasons} />
              )}
            </>
          )}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Navegação principal">
        {visibleTabs.filter(item => ["home", "plantel", "agenda", "treinos", "jogos"].includes(item.id)).map((item) => (
          <button key={item.id} className={tab === item.id ? "bottom-nav-item active" : "bottom-nav-item"} onClick={() => setTab(item.id)}>
            <span className={"nav-color-" + item.id}><NavigationIcon name={item.id} /></span><small>{item.label}</small>
          </button>
        ))}
        {visibleTabs.some(item => !["home", "plantel", "agenda", "treinos", "jogos"].includes(item.id)) &&
          <button type="button" className={!["home", "plantel", "agenda", "treinos", "jogos"].includes(tab) ? "bottom-nav-item active" : "bottom-nav-item"}
            aria-haspopup="dialog" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)}>
            <span><NavigationIcon name="more" /></span><small>Mais</small>
          </button>}
      </nav>
      {mobileMenuOpen && <ActionDialog label="Mais áreas" onClose={() => setMobileMenuOpen(false)}>
        <div className="mobile-more-menu"><p className="eyebrow">Navegação</p><h2>Mais áreas</h2>
          {visibleTabs.filter(item => !["home", "plantel", "agenda", "treinos", "jogos"].includes(item.id)).map(item =>
            <button type="button" key={item.id} aria-current={tab === item.id ? "page" : undefined}
              onClick={() => { setTab(item.id); setMobileMenuOpen(false); }}>
              <span className={"nav-icon nav-color-" + item.id} aria-hidden="true"><NavigationIcon name={item.id} /></span>{item.label}<span aria-hidden="true">→</span>
            </button>)}
        </div>
      </ActionDialog>}
    </div>
  );
}

type CoachProfileSummary = Pick<Profile, "id" | "full_name" | "login_code">;
type TeamAssignmentSummary = { id: string; profile_id: string };

function StaffView({
  client,
  clubId,
  profileId,
  teamSeason,
  teamSeasons,
}: {
  client: SupabaseClient<any>;
  clubId: string;
  profileId: string;
  teamSeason: TeamSeason;
  teamSeasons: TeamSeason[];
}) {
  const [section, setSection] = useState<"users" | "areas" | "coaches" | "sensitive">("users");
  const [coaches, setCoaches] = useState<CoachProfileSummary[]>([]);
  const [assignments, setAssignments] = useState<TeamAssignmentSummary[]>([]);
  const [selectedCoachId, setSelectedCoachId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyAssignmentId, setBusyAssignmentId] = useState("");
  const [message, setMessage] = useState("");
  const [reloadCounter, setReloadCounter] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadStaff() {
      setLoading(true);
      const [coachResult, assignmentResult] = await Promise.all([
        client
          .from("profiles")
          .select("id, full_name, login_code")
          .eq("club_id", clubId)
          .in("role", ["coach", "coordinator"])
          .order("full_name"),
        client
          .from("team_assignments")
          .select("id, profile_id")
          .eq("team_season_id", teamSeason.id)
          .order("created_at"),
      ]);

      if (!active) return;
      if (coachResult.error || assignmentResult.error) {
        setMessage("Não foi possível carregar a equipa técnica. Confirma as permissões e tenta novamente.");
      } else {
        setCoaches((coachResult.data ?? []) as CoachProfileSummary[]);
        setAssignments((assignmentResult.data ?? []) as TeamAssignmentSummary[]);
        setMessage("");
      }
      setLoading(false);
    }

    void loadStaff();
    return () => { active = false; };
  }, [client, clubId, teamSeason.id, reloadCounter]);

  const assignedIds = new Set(assignments.map((assignment) => assignment.profile_id));
  const assignedCoaches = assignments.flatMap((assignment) => {
    const coach = coaches.find((candidate) => candidate.id === assignment.profile_id);
    return coach ? [{ ...assignment, coach }] : [];
  });
  const availableCoaches = coaches.filter((coach) => !assignedIds.has(coach.id));

  async function assignCoach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCoachId) return;
    setBusy(true);
    setMessage("");
    const { error } = await client.from("team_assignments").insert({
      profile_id: selectedCoachId,
      team_season_id: teamSeason.id,
    });
    setBusy(false);
    if (error) {
      setMessage("Não foi possível associar o treinador. Atualiza a página e tenta novamente.");
      return;
    }
    setSelectedCoachId("");
    setMessage("Treinador associado à equipa.");
    setReloadCounter((value) => value + 1);
  }

  async function removeCoach(assignmentId: string, coachName: string) {
    if (!window.confirm(`Retirar ${coachName} da equipa ${teamSeason.teams?.name ?? "Equipa"}?`)) return;
    setBusyAssignmentId(assignmentId);
    setMessage("");
    const { error } = await client.from("team_assignments").delete().eq("id", assignmentId);
    setBusyAssignmentId("");
    if (error) {
      setMessage("Não foi possível retirar o treinador desta equipa.");
      return;
    }
    setMessage("Treinador retirado da equipa.");
    setReloadCounter((value) => value + 1);
  }

  return (
    <div className="page-stack">
      <PageTitle
        eyebrow="Direção"
        title="Equipa técnica"
        subtitle={`${teamSeason.teams?.name ?? "Equipa"} · ${teamSeason.seasons?.name ?? "Época"}`}
      />
      <div className="segmented-control evolution-tabs club-tabs staff-tabs" role="tablist" aria-label="Gestão de equipa e acessos">
        <button className={section === "users" ? "selected" : ""} onClick={() => setSection("users")}>Gestão de Utilizadores</button>
        <button className={section === "areas" ? "selected" : ""} onClick={() => setSection("areas")}>Acessos por área</button>
        <button className={section === "coaches" ? "selected" : ""} onClick={() => setSection("coaches")}>Treinadores</button>
        <button className={section === "sensitive" ? "selected" : ""} onClick={() => setSection("sensitive")}>Acessos sensíveis</button>
      </div>
      {section === "users" && <UserManagementView client={client} clubId={clubId} teamOptions={teamSeasons.map((item) => ({ id: item.id, label: `${item.teams?.name ?? "Equipa"} · ${item.seasons?.name ?? "Época"}` }))} />}
      {section === "areas" && <StaffAreaAccessView client={client} clubId={clubId} />}
      {section === "coaches" && <>
      {message && <div className="notice-banner" role="status">{message}</div>}
      <section className="panel roster-panel">
        <div className="roster-toolbar">
          <div><p className="eyebrow">Treinadores atribuídos</p><h2>{teamSeason.teams?.name ?? "Equipa"}</h2></div>
          <span className="count-pill">{assignedCoaches.length}</span>
        </div>
        {loading ? (
          <div className="center-inline"><span className="loader" />A carregar a equipa técnica…</div>
        ) : assignedCoaches.length === 0 ? (
          <EmptyState
            title="Ainda não há treinadores atribuídos"
            detail={coaches.length === 0
              ? "Quando as contas dos treinadores forem criadas, aparecem aqui para serem associadas à equipa."
              : "Seleciona um treinador abaixo para o associar a esta equipa."}
          />
        ) : (
          <div className="roster-list">
            {assignedCoaches.map(({ id, coach }) => (
              <div className="roster-row staff-row" key={id}>
                <span className="shirt-number">{initials(coach.full_name)}</span>
                <span className="roster-player"><strong>{coach.full_name}</strong><small>Treinador / coordenador · {coach.login_code || "ID pendente"}</small></span>
                <button
                  className="button button-secondary button-small"
                  disabled={busyAssignmentId === id}
                  onClick={() => void removeCoach(id, coach.full_name)}
                >
                  {busyAssignmentId === id ? "A retirar…" : "Retirar"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {!loading && availableCoaches.length > 0 && (
        <form className="panel form-panel" onSubmit={(event) => void assignCoach(event)}>
          <div className="panel-heading"><div><p className="eyebrow">Atribuição</p><h2>Associar treinador</h2></div></div>
          <div className="form-grid">
            <label className="field-wide">Treinador
              <select value={selectedCoachId} onChange={(event) => setSelectedCoachId(event.target.value)} required>
                <option value="">Seleciona um treinador</option>
                {availableCoaches.map((coach) => (
                  <option key={coach.id} value={coach.id}>{coach.full_name} · {coach.login_code}</option>
                ))}
              </select>
            </label>
          </div>
          <button className="button button-primary" disabled={busy}>{busy ? "A associar…" : "Associar à equipa"}</button>
        </form>
      )}
      {!loading && coaches.length > 0 && availableCoaches.length === 0 && (
        <p className="privacy-hint">Todos os treinadores deste clube já estão associados a esta época.</p>
      )}
      </>}
      {section === "sensitive" && <SensitiveAccessView client={client} clubId={clubId} profileId={profileId} teamSeason={teamSeason} />}
    </div>
  );
}

function HomeView({
  profile,
  teamName,
  rosterCount,
  nextTraining,
  nextMatch,
  setTab,
  availableTabs,
}: {
  profile: Profile;
  teamName: string;
  rosterCount: number;
  nextTraining?: TrainingSession;
  nextMatch?: MatchRecord;
  setTab: (tab: TabId) => void;
  availableTabs: TabId[];
}) {
  const firstName = profile.full_name.split(/\s+/)[0];
  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <p className="eyebrow">{formatLongDate(new Date())}</p>
          <h1>Olá, {firstName}.</h1>
          <p className="muted">Aqui está o ponto de situação da equipa {teamName}.</p>
        </div>
        <span className="team-badge"><span className="team-badge-ball">●</span> {teamName}</span>
      </section>

      <section className="stats-grid">
        <StatCard label="Atletas no clube" value={String(rosterCount)} detail="inscritos nesta época" icon="♟" />
        <StatCard label="Próximo treino" value={nextTraining ? formatShortDate(nextTraining.starts_at) : "—"} detail={nextTraining ? formatTime(nextTraining.starts_at) : "sem treino marcado"} icon="▦" />
        <StatCard label="Próximo jogo" value={nextMatch ? formatShortDate(nextMatch.kickoff_at) : "—"} detail={nextMatch ? "vs. " + nextMatch.opponent : "sem jogo marcado"} icon="◉" />
      </section>

      <section className="home-columns">
        <article className="panel next-event-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">A seguir</p><h2>Agenda da equipa</h2></div>
            <button className="text-button" onClick={() => setTab("agenda")}>Ver agenda <span>→</span></button>
          </div>
          {nextTraining || nextMatch ? (
            <div className="upcoming-list">
              {nextTraining && <UpcomingItem type="Treino" title={nextTraining.title} date={nextTraining.starts_at} place={nextTraining.venue ?? "Local por definir"} />}
              {nextMatch && <UpcomingItem type="Jogo" title={`${teamName} vs. ${nextMatch.opponent}`} date={nextMatch.kickoff_at} place={nextMatch.venue ?? "Local por definir"} />}
            </div>
          ) : (
            <EmptyState title="A agenda está livre" detail="Marca o próximo treino ou jogo para começar a organizar a época." />
          )}
        </article>
        <article className="panel quick-actions-panel">
          <div className="panel-heading"><div><p className="eyebrow">Atalhos</p><h2>O que precisas?</h2></div></div>
          <div className="quick-actions">
            {availableTabs.includes("plantel") && <button onClick={() => setTab("plantel")}><span className="quick-icon">＋</span><span>Adicionar atleta</span><b>→</b></button>}
            {availableTabs.includes("treinos") && <button onClick={() => setTab("treinos")}><span className="quick-icon">▦</span><span>Marcar treino</span><b>→</b></button>}
            {availableTabs.includes("jogos") && <button onClick={() => setTab("jogos")}><span className="quick-icon">◉</span><span>Preparar jogo</span><b>→</b></button>}
          </div>
        </article>
      </section>

      <div className="footnote"><span>●</span> Apoio ao treinador. Os dados pertencem ao clube.</div>
    </div>
  );
}

function StatCard({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: string }) {
  return (
    <article className="stat-card">
      <div className="stat-card-top"><span>{label}</span><span className="stat-icon">{icon}</span></div>
      <strong>{value}</strong><small>{detail}</small>
    </article>
  );
}

function UpcomingItem({ type, title, date, place }: { type: string; title: string; date: string; place: string }) {
  return (
    <div className="upcoming-item">
      <div className="date-block"><strong>{new Intl.DateTimeFormat("pt-PT", { day: "2-digit", timeZone: "Europe/Lisbon" }).format(new Date(date))}</strong><small>{new Intl.DateTimeFormat("pt-PT", { month: "short", timeZone: "Europe/Lisbon" }).format(new Date(date)).replace(".", "")}</small></div>
      <div className="upcoming-copy"><span className="event-type">{type} · {formatTime(date)}</span><strong>{title}</strong><small>{place}</small></div>
      <span className="event-arrow">↗</span>
    </div>
  );
}

function RosterView({
  requestedId, onRequestHandled,
  client,
  profileId,
  teamSeason,
  registrations,
  onCreated,
  setNotice,
}: {
  requestedId: string | null;
  onRequestHandled: () => void;
  client: SupabaseClient<any>;
  profileId: string;
  teamSeason: TeamSeason;
  registrations: Registration[];
  onCreated: () => void;
  setNotice: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [position, setPosition] = useState("");
  const [selected, setSelected] = useState<Registration | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editNumber, setEditNumber] = useState("");
  const [editPosition, setEditPosition] = useState("");
  const [editDateOfBirth, setEditDateOfBirth] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editEmergencyContactName, setEditEmergencyContactName] = useState("");
  const [editEmergencyContactPhone, setEditEmergencyContactPhone] = useState("");
  const [editGuardianName, setEditGuardianName] = useState("");
  const [editGuardianPhone, setEditGuardianPhone] = useState("");
  const [editGuardianEmail, setEditGuardianEmail] = useState("");
  const [editFederationNumber, setEditFederationNumber] = useState("");
  const [editFederationStatus, setEditFederationStatus] = useState<"pending" | "active" | "expired" | "suspended">("pending");
  const [editRegistrationExpiresOn, setEditRegistrationExpiresOn] = useState("");
  const [editMedicalExamExpiresOn, setEditMedicalExamExpiresOn] = useState("");
  const [busyEdit, setBusyEdit] = useState(false);
  const [busyRemove, setBusyRemove] = useState(false);
  const [profileTab, setProfileTab] = useState<"profile" | "documents" | "evolution">("profile");
  useEffect(() => {
    if (!requestedId) return;
    const player = registrations.find(item => item.id === requestedId);
    if (player) { setSelected(player); setEditing(false); setProfileTab("profile"); onRequestHandled(); }
  }, [requestedId, registrations, onRequestHandled]);
  const [athleteProfile, setAthleteProfile] = useState<AthleteProfileRecord | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [documents, setDocuments] = useState<AthleteDocument[]>([]);
  const [developmentRecords, setDevelopmentRecords] = useState<AthleteDevelopmentRecord[]>([]);
  const [progress, setProgress] = useState<AthleteProgress>({ present: 0, attendanceMarked: 0, callups: 0, goals: 0, assists: 0, yellowCards: 0, redCards: 0, technicalAverage: null, tacticalAverage: null });
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentType, setDocumentType] = useState<AthleteDocument["document_type"]>("other");
  const [documentExpiry, setDocumentExpiry] = useState("");
  const [developmentBusy, setDevelopmentBusy] = useState(false);
  const [developmentFocus, setDevelopmentFocus] = useState<AthleteDevelopmentRecord["focus"]>("technical");
  const [developmentObservation, setDevelopmentObservation] = useState("");
  const [developmentDate, setDevelopmentDate] = useState(dateInputValue());

  useEffect(() => {
    let active = true;
    const selectedRegistration = selected;
    const athleteId = selectedRegistration?.athlete?.id;
    if (!selectedRegistration || !athleteId) {
      setAthleteProfile(null);
      setDocuments([]);
      setDevelopmentRecords([]);
      setProgress({ present: 0, attendanceMarked: 0, callups: 0, goals: 0, assists: 0, yellowCards: 0, redCards: 0, technicalAverage: null, tacticalAverage: null });
      setProfileLoading(false);
      return () => { active = false; };
    }
    const registrationId = selectedRegistration.id;

    async function loadAthleteProfile() {
      setProfileLoading(true);
      setProfileError("");
      const [profileResult, documentsResult, developmentResult, attendanceResult, squadResult, eventsResult, reviewsResult] = await Promise.all([
        client.from("athletes").select("id, full_name, date_of_birth, phone, email, emergency_contact_name, emergency_contact_phone, guardian_name, guardian_phone, guardian_email").eq("id", athleteId).maybeSingle(),
        client.from("athlete_documents").select("id, registration_id, file_path, file_name, mime_type, file_size_bytes, document_type, expires_on, created_at").eq("registration_id", registrationId).order("created_at", { ascending: false }),
        client.from("athlete_development_records").select("id, registration_id, entry_date, focus, observation, created_by, created_at").eq("registration_id", registrationId).order("entry_date", { ascending: false }),
        client.from("attendance").select("status").eq("registration_id", registrationId),
        client.from("match_squad").select("match_id").eq("registration_id", registrationId),
        client.from("match_events").select("event_type").eq("athlete_registration_id", registrationId).in("event_type", ["goal", "assist", "yellow_card", "red_card"]),
        client.from("athlete_match_reviews").select("technical_rating, tactical_rating").eq("registration_id", registrationId),
      ]);
      if (!active) return;
      if (profileResult.error || !profileResult.data) setProfileError("Não foi possível carregar a ficha pessoal do atleta.");
      else setAthleteProfile(profileResult.data as AthleteProfileRecord);
      if (documentsResult.error || developmentResult.error || attendanceResult.error || squadResult.error || eventsResult.error || reviewsResult.error) {
        setProfileError("Algumas partes do perfil não carregaram. Atualiza a página e tenta novamente.");
      }
      setDocuments((documentsResult.data ?? []) as AthleteDocument[]);
      setDevelopmentRecords((developmentResult.data ?? []) as AthleteDevelopmentRecord[]);
      const attendanceRows = attendanceResult.data ?? [];
      const markedAttendance = attendanceRows.filter((item: { status: string }) => item.status !== "pending");
      const events = (eventsResult.data ?? []) as { event_type: string }[];
      const reviews = (reviewsResult.data ?? []) as { technical_rating: number | null; tactical_rating: number | null }[];
      const average = (values: (number | null)[]) => {
        const valid = values.filter((value): value is number => value !== null && Number.isFinite(Number(value))).map(Number);
        return valid.length ? Math.round(valid.reduce((sum, value) => sum + value, 0) / valid.length * 10) / 10 : null;
      };
      setProgress({
        present: markedAttendance.filter((item: { status: string }) => item.status === "present").length,
        attendanceMarked: markedAttendance.length,
        callups: squadResult.data?.length ?? 0,
        goals: events.filter((item) => item.event_type === "goal").length,
        assists: events.filter((item) => item.event_type === "assist").length,
        yellowCards: events.filter((item) => item.event_type === "yellow_card").length,
        redCards: events.filter((item) => item.event_type === "red_card").length,
        technicalAverage: average(reviews.map((item) => item.technical_rating)),
        tacticalAverage: average(reviews.map((item) => item.tactical_rating)),
      });
      setProfileLoading(false);
    }
    void loadAthleteProfile();
    return () => { active = false; };
  }, [client, selected?.id, selected?.athlete?.id]);

  async function createAthlete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const { error } = await client.rpc("create_athlete_registration", {
      p_team_season_id: teamSeason.id,
      p_full_name: name.trim(),
      p_shirt_number: number ? Number(number) : null,
      p_position: position.trim() || null,
    });
    setBusy(false);
    if (error) {
      setNotice("Não foi possível adicionar o atleta. Confirma as permissões e tenta novamente.");
      return;
    }
    setName("");
    setNumber("");
    setPosition("");
    setShowForm(false);
    setNotice("Atleta adicionado ao plantel.");
    onCreated();
  }

  function startEditing() {
    if (!selected) return;
    setEditName(selected.athlete?.full_name ?? "");
    setEditNumber(selected.shirt_number?.toString() ?? "");
    setEditPosition(selected.position ?? "");
    setEditDateOfBirth(athleteProfile?.date_of_birth ?? "");
    setEditPhone(athleteProfile?.phone ?? "");
    setEditEmail(athleteProfile?.email ?? "");
    setEditEmergencyContactName(athleteProfile?.emergency_contact_name ?? "");
    setEditEmergencyContactPhone(athleteProfile?.emergency_contact_phone ?? "");
    setEditGuardianName(athleteProfile?.guardian_name ?? "");
    setEditGuardianPhone(athleteProfile?.guardian_phone ?? "");
    setEditGuardianEmail(athleteProfile?.guardian_email ?? "");
    setEditFederationNumber(selected.federation_number ?? "");
    setEditFederationStatus(selected.federation_status ?? "pending");
    setEditRegistrationExpiresOn(selected.registration_expires_on ?? "");
    setEditMedicalExamExpiresOn(selected.medical_exam_expires_on ?? "");
    setEditing(true);
  }

  async function saveAthlete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const fullName = editName.trim();
    if (!fullName) return;

    setBusyEdit(true);
    setNotice("");
    const shirtNumber = editNumber ? Number(editNumber) : null;
    const { error } = await client.rpc("update_full_athlete_profile", {
      p_registration_id: selected.id,
      p_full_name: fullName,
      p_shirt_number: shirtNumber,
      p_position: editPosition.trim() || null,
      p_injured: selected.injured ?? false,
      p_date_of_birth: editDateOfBirth || null,
      p_phone: editPhone.trim() || null,
      p_email: editEmail.trim() || null,
      p_emergency_contact_name: editEmergencyContactName.trim() || null,
      p_emergency_contact_phone: editEmergencyContactPhone.trim() || null,
      p_guardian_name: editGuardianName.trim() || null,
      p_guardian_phone: editGuardianPhone.trim() || null,
      p_guardian_email: editGuardianEmail.trim() || null,
      p_federation_number: editFederationNumber.trim() || null,
      p_federation_status: editFederationStatus,
      p_registration_expires_on: editRegistrationExpiresOn || null,
      p_medical_exam_expires_on: editMedicalExamExpiresOn || null,
    });
    setBusyEdit(false);
    if (error) {
      setNotice("Não foi possível guardar a ficha do atleta. Confirma as permissões e tenta novamente.");
      return;
    }

    setSelected({
      ...selected,
      shirt_number: shirtNumber,
      position: editPosition.trim() || null,
      federation_number: editFederationNumber.trim() || null,
      federation_status: editFederationStatus,
      registration_expires_on: editRegistrationExpiresOn || null,
      medical_exam_expires_on: editMedicalExamExpiresOn || null,
      athlete: { id: selected.athlete?.id, full_name: fullName },
    });
    setAthleteProfile((current) => current ? {
      ...current,
      full_name: fullName,
      date_of_birth: editDateOfBirth || null,
      phone: editPhone.trim() || null,
      email: editEmail.trim() || null,
      emergency_contact_name: editEmergencyContactName.trim() || null,
      emergency_contact_phone: editEmergencyContactPhone.trim() || null,
      guardian_name: editGuardianName.trim() || null,
      guardian_phone: editGuardianPhone.trim() || null,
      guardian_email: editGuardianEmail.trim() || null,
    } : current);
    setEditing(false);
    setNotice("Perfil do atleta atualizado.");
    onCreated();
  }

  async function uploadAthleteDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const fileInput = form.elements.namedItem("athlete-document") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!file) { setNotice("Escolhe primeiro um documento para carregar."); return; }
    const mimeType = athleteDocumentMime(file);
    if (!mimeType) { setNotice("Formato não suportado. Usa PDF, Word, JPG, PNG ou WEBP."); return; }
    if (file.size > 10 * 1024 * 1024) { setNotice("O ficheiro excede o limite de 10 MB."); return; }

    setDocumentBusy(true);
    try {
      const filePath = `${selected.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
      const { error: uploadError } = await client.storage.from("athlete-documents").upload(filePath, file, { contentType: mimeType, upsert: false });
      if (uploadError) throw uploadError;
      const document: AthleteDocument = {
        id: crypto.randomUUID(), registration_id: selected.id, file_path: filePath, file_name: file.name,
        mime_type: mimeType, file_size_bytes: file.size, document_type: documentType, expires_on: documentExpiry || null,
        created_at: new Date().toISOString(),
      };
      const { error: metadataError } = await client.from("athlete_documents").insert({
        ...document, uploaded_by: profileId,
      });
      if (metadataError) {
        await client.storage.from("athlete-documents").remove([filePath]);
        throw metadataError;
      }
      setDocuments((current) => [document, ...current]);
      form.reset();
      setDocumentType("other"); setDocumentExpiry("");
      setNotice("Documento guardado no perfil do atleta.");
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "erro inesperado";
      setNotice(`Não foi possível guardar o documento: ${message}`);
    } finally {
      setDocumentBusy(false);
    }
  }

  async function openAthleteDocument(document: AthleteDocument) {
    const { data, error } = await client.storage.from("athlete-documents").createSignedUrl(document.file_path, 120);
    if (error || !data?.signedUrl) { setNotice("Não foi possível abrir o documento. Confirma o acesso à equipa."); return; }
    window.location.assign(data.signedUrl);
  }

  async function removeAthleteDocument(document: AthleteDocument) {
    if (!window.confirm(`Apagar o documento “${document.file_name}” deste perfil?`)) return;
    const { error: rowError } = await client.from("athlete_documents").delete().eq("id", document.id);
    if (rowError) { setNotice("Não foi possível apagar o documento: " + rowError.message); return; }
    const { error: fileError } = await client.storage.from("athlete-documents").remove([document.file_path]);
    setDocuments((current) => current.filter((item) => item.id !== document.id));
    setNotice(fileError ? "O documento saiu do perfil, mas o ficheiro ficou pendente de remoção." : "Documento removido do perfil.");
  }

  async function addDevelopmentRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !developmentObservation.trim()) return;
    setDevelopmentBusy(true);
    const record: AthleteDevelopmentRecord = {
      id: crypto.randomUUID(), registration_id: selected.id, entry_date: developmentDate,
      focus: developmentFocus, observation: developmentObservation.trim(), created_by: profileId,
      created_at: new Date().toISOString(),
    };
    const { error } = await client.from("athlete_development_records").insert(record);
    setDevelopmentBusy(false);
    if (error) { setNotice("Não foi possível guardar a nota de evolução: " + error.message); return; }
    setDevelopmentRecords((current) => [record, ...current].sort((a, b) => b.entry_date.localeCompare(a.entry_date)));
    setDevelopmentObservation("");
    setDevelopmentDate(dateInputValue());
    setNotice("Nota de evolução adicionada ao perfil.");
  }

  async function removeDevelopmentRecord(record: AthleteDevelopmentRecord) {
    if (!window.confirm("Apagar esta nota de evolução?")) return;
    const { error } = await client.from("athlete_development_records").delete().eq("id", record.id);
    if (error) { setNotice("Não foi possível apagar a nota: " + error.message); return; }
    setDevelopmentRecords((current) => current.filter((item) => item.id !== record.id));
    setNotice("Nota de evolução removida.");
  }

  function getAvailability(item: Registration) {
    return item.availability?.status ?? (item.injured ? "unavailable" : "available");
  }

  function getAvailabilityLabel(item: Registration) {
    const status = getAvailability(item);
    return status === "restricted" ? "Condicionado" : status === "unavailable" ? "Indisponível" : "Disponível";
  }

  async function removeAthlete() {
    if (!selected || busyRemove) return;
    const athleteName = selected.athlete?.full_name ?? "este atleta";
    const confirmed = window.confirm(
      `Queres remover ${athleteName} do plantel ${teamSeason.teams?.name ?? "desta equipa"} ${teamSeason.seasons?.name ?? ""}? Deixará de aparecer no plantel e nas convocatórias futuras. Os registos já guardados ficam preservados.`,
    );
    if (!confirmed) return;

    setBusyRemove(true);
    setNotice("");
    const { error } = await client.rpc("remove_athlete_registration", {
      p_registration_id: selected.id,
    });
    setBusyRemove(false);
    if (error) {
      setNotice("Não foi possível remover o atleta do plantel. Confirma as permissões e tenta novamente.");
      return;
    }

    setSelected(null);
    setEditing(false);
    setNotice("Atleta removido do plantel. Os registos anteriores foram preservados.");
    onCreated();
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow={`Época ${teamSeason.seasons?.name ?? ""}`} title={`Plantel ${teamSeason.teams?.name ?? ""}`} subtitle={registrations.length + " atletas inscritos"} action={<button className="button button-primary" onClick={() => setShowForm((value) => !value)}>{showForm ? "Fechar" : "＋ Adicionar atleta"}</button>} />
      {showForm && (
        <ActionDialog label="Adicionar atleta" onClose={() => setShowForm(false)}>
        <form className="panel form-panel" onSubmit={(event) => void createAthlete(event)}>
          <div className="panel-heading"><div><p className="eyebrow">Novo registo</p><h2>Ficha de atleta</h2></div></div>
          <div className="form-grid">
            <label className="field-wide">Nome completo<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></label>
            <label>Número<input type="number" min="1" max="99" inputMode="numeric" value={number} onChange={(event) => setNumber(event.target.value)} /></label>
            <label>Posição<input value={position} onChange={(event) => setPosition(event.target.value)} placeholder="Ex.: defesa" maxLength={50} /></label>
          </div>
          <p className="privacy-hint">Os perfis são internos à direção e aos treinadores. Os atletas não recebem contas de acesso.</p>
          <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar atleta"}</button>
        </form>
        </ActionDialog>
      )}
      {selected && !editing && (
        <ActionDialog label="Perfil do atleta" onClose={() => { setSelected(null); setEditing(false); }}>
        <article className="panel athlete-detail">
          <button type="button" className="close-button" onClick={() => { setSelected(null); setEditing(false); }} aria-label="Fechar perfil">×</button>
          <p className="eyebrow">Perfil do atleta · {teamSeason.teams?.name ?? "Equipa"}</p>
          <h2>{selected.athlete?.full_name ?? "Atleta"}</h2>
          <div className="detail-chips">
            <span>#{selected.shirt_number ?? "—"}</span>
            <span>{selected.position || "Posição por definir"}</span>
            <span className={getAvailability(selected) !== "available" ? "injured-chip" : ""}>{getAvailabilityLabel(selected)}</span>
          </div>
          {selected.availability?.coach_restriction && <p className="privacy-hint">Instrução da equipa de saúde: {selected.availability.coach_restriction}{selected.availability.valid_until ? ` · até ${new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon" }).format(new Date(selected.availability.valid_until + "T12:00:00"))}` : ""}</p>}
          <div className="segmented-control athlete-profile-tabs" role="tablist" aria-label="Secções do perfil do atleta">
            <button type="button" role="tab" aria-selected={profileTab === "profile"} className={profileTab === "profile" ? "selected" : ""} onClick={() => setProfileTab("profile")}>Ficha</button>
            <button type="button" role="tab" aria-selected={profileTab === "documents"} className={profileTab === "documents" ? "selected" : ""} onClick={() => setProfileTab("documents")}>Documentos <span>{documents.length}</span></button>
            <button type="button" role="tab" aria-selected={profileTab === "evolution"} className={profileTab === "evolution" ? "selected" : ""} onClick={() => setProfileTab("evolution")}>Evolução</button>
          </div>
          {profileError && <p className="notice-banner" role="status">{profileError}</p>}
          {profileLoading ? <div className="center-inline"><span className="loader" />A carregar o perfil…</div> : (
            <>
              {profileTab === "profile" && <div className="athlete-profile-grid">
                <div><small>Data de nascimento</small><strong>{athleteProfile?.date_of_birth ? new Intl.DateTimeFormat("pt-PT", { dateStyle: "long", timeZone: "Europe/Lisbon" }).format(new Date(athleteProfile.date_of_birth + "T12:00:00")) : "Sem registo"}</strong></div>
                <div><small>Contacto do atleta</small><strong>{athleteProfile?.phone || "Sem telefone"}</strong><span>{athleteProfile?.email || "Sem email"}</span></div>
                <div><small>Contacto de emergência</small><strong>{athleteProfile?.emergency_contact_name || "Sem registo"}</strong><span>{athleteProfile?.emergency_contact_phone || "Adiciona um telefone de contacto"}</span></div>
                {(athleteProfile?.guardian_name || athleteProfile?.guardian_phone || athleteProfile?.guardian_email) && <div><small>Encarregado · contacto interno</small><strong>{athleteProfile.guardian_name || "Sem nome"}</strong><span>{[athleteProfile.guardian_phone, athleteProfile.guardian_email].filter(Boolean).join(" · ")}</span></div>}
                <div><small>Estado desportivo</small><strong>{getAvailabilityLabel(selected)}</strong><span>{selected.injured ? "Assinalado como lesionado" : "Estado operacional da equipa"}</span></div>
                <div><small>Inscrição federativa</small><strong>{federationStatusLabel(selected.federation_status)}</strong><span>{selected.federation_number ? `N.º ${selected.federation_number} · ` : ""}{selected.registration_expires_on ? `válida até ${formatDate(selected.registration_expires_on)}` : "sem validade indicada"}</span></div>
                <div><small>Exame médico</small><strong className={isExpired(selected.medical_exam_expires_on) ? "profile-expired" : ""}>{selected.medical_exam_expires_on ? formatDate(selected.medical_exam_expires_on) : "Sem registo"}</strong><span>{selected.active ? teamSeason.seasons?.name ?? "Época atual" : "Inscrição inativa"}</span></div>
              </div>}

              {profileTab === "documents" && <div className="athlete-profile-section">
                <form className="athlete-document-upload" onSubmit={(event) => void uploadAthleteDocument(event)}>
                  <label>Adicionar ao arquivo do atleta<input type="file" name="athlete-document" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp" /></label>
                  <label>Tipo<select value={documentType} onChange={(event) => setDocumentType(event.target.value as AthleteDocument["document_type"])}><option value="registration">Inscrição</option><option value="medical">Exame médico</option><option value="identity">Identificação</option><option value="consent">Autorização</option><option value="insurance">Seguro</option><option value="other">Outro</option></select></label>
                  <label>Validade<input type="date" value={documentExpiry} onChange={(event) => setDocumentExpiry(event.target.value)} /></label>
                  <button className="button button-primary button-small" disabled={documentBusy}>{documentBusy ? "A carregar…" : "＋ Guardar documento"}</button>
                  <small>PDF, Word ou imagem · máximo 10 MB · ficheiros privados da equipa</small>
                </form>
                {documents.length === 0 ? <EmptyState title="Ainda sem documentos" detail="Guarda aqui inscrições, autorizações e documentos do atleta." /> : (
                  <div className="athlete-document-list">{documents.map((document) => <article key={document.id}>
                    <span className="athlete-document-icon">▤</span>
                    <div><strong>{document.file_name}</strong><small>{athleteDocumentTypeLabel(document.document_type)} · {formatFileSize(document.file_size_bytes)} · {document.expires_on ? <span className={isExpired(document.expires_on) ? "profile-expired" : ""}>{isExpired(document.expires_on) ? "expirou" : "válido até"} {formatDate(document.expires_on)}</span> : new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeZone: "Europe/Lisbon" }).format(new Date(document.created_at))}</small></div>
                    <button type="button" className="button button-secondary button-small" onClick={() => void openAthleteDocument(document)}>Abrir</button>
                    <button type="button" className="text-button danger-text" aria-label={`Apagar ${document.file_name}`} onClick={() => void removeAthleteDocument(document)}>Apagar</button>
                  </article>)}</div>
                )}
              </div>}

              {profileTab === "evolution" && <div className="athlete-profile-section">
                <AthleteMatchHistory client={client} registrationId={selected.id} />
                <div className="athlete-progress-grid">
                  <article><small>Assiduidade</small><strong>{progress.attendanceMarked ? `${Math.round(progress.present / progress.attendanceMarked * 100)}%` : "—"}</strong><span>{progress.present} presenças · {progress.attendanceMarked} registos</span></article>
                  <article><small>Convocatórias</small><strong>{progress.callups}</strong><span>jogos registados</span></article>
                  <article><small>Golos · assistências</small><strong>{progress.goals} · {progress.assists}</strong><span>na época selecionada</span></article>
                  <article><small>Cartões amarelos · vermelhos</small><strong>{progress.yellowCards} · {progress.redCards}</strong><span>na época selecionada</span></article>
                  <article><small>Avaliação técnica média</small><strong>{progress.technicalAverage === null ? "—" : `${progress.technicalAverage}/10`}</strong><span>registos pós-jogo</span></article>
                  <article><small>Avaliação tática média</small><strong>{progress.tacticalAverage === null ? "—" : `${progress.tacticalAverage}/10`}</strong><span>registos pós-jogo</span></article>
                </div>
                <form className="athlete-development-form" onSubmit={(event) => void addDevelopmentRecord(event)}>
                  <div className="panel-heading"><div><p className="eyebrow">Acompanhamento técnico</p><h3>Nova nota de evolução</h3></div></div>
                  <div className="form-grid">
                    <label>Data<input type="date" value={developmentDate} onChange={(event) => setDevelopmentDate(event.target.value)} required /></label>
                    <label>Área<select value={developmentFocus} onChange={(event) => setDevelopmentFocus(event.target.value as AthleteDevelopmentRecord["focus"])}><option value="technical">Técnica</option><option value="tactical">Tática</option><option value="physical">Física</option><option value="attitude">Atitude</option><option value="goal">Objetivo</option></select></label>
                    <label className="field-wide">Observação<textarea value={developmentObservation} onChange={(event) => setDevelopmentObservation(event.target.value)} rows={3} maxLength={3000} placeholder="Evolução observada, ponto a trabalhar ou objetivo definido…" required /></label>
                  </div>
                  <button className="button button-primary button-small" disabled={developmentBusy}>{developmentBusy ? "A guardar…" : "＋ Guardar nota"}</button>
                </form>
                {developmentRecords.length === 0 ? <EmptyState title="Sem notas de evolução" detail="Regista objetivos e observações para acompanhar o progresso ao longo da época." /> : (
                  <div className="athlete-development-list">{developmentRecords.map((record) => <article key={record.id}>
                    <div className="athlete-development-date"><strong>{new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short" }).format(new Date(record.entry_date + "T12:00:00"))}</strong><small>{new Intl.DateTimeFormat("pt-PT", { year: "numeric" }).format(new Date(record.entry_date + "T12:00:00"))}</small></div>
                    <div><span className="eyebrow">{developmentFocusLabel(record.focus)}</span><p>{record.observation}</p></div>
                    <button type="button" className="text-button danger-text" aria-label="Apagar nota de evolução" onClick={() => void removeDevelopmentRecord(record)}>Apagar</button>
                  </article>)}</div>
                )}
              </div>}
            </>
          )}
          <div className="form-actions athlete-actions">
            <button type="button" className="button button-secondary button-small" disabled={profileLoading || !athleteProfile} onClick={startEditing}>Editar perfil</button>
            <button type="button" className="button button-danger button-small" disabled={busyRemove} onClick={() => void removeAthlete()}>{busyRemove ? "A remover…" : "Remover do plantel"}</button>
          </div>
        </article>
        </ActionDialog>
      )}
      {selected && editing && (
        <ActionDialog label="Editar atleta" onClose={() => setEditing(false)}>
        <form className="panel form-panel" onSubmit={(event) => void saveAthlete(event)}>
          <button type="button" className="close-button" onClick={() => setEditing(false)} aria-label="Cancelar edição">×</button>
          <div className="panel-heading"><div><p className="eyebrow">Ficha de atleta</p><h2>Editar atleta</h2></div></div>
          <div className="form-grid">
            <label className="field-wide">Nome completo<input value={editName} onChange={(event) => setEditName(event.target.value)} required maxLength={120} /></label>
            <label>Número<input type="number" min="1" max="99" inputMode="numeric" value={editNumber} onChange={(event) => setEditNumber(event.target.value)} /></label>
            <label>Posição<input value={editPosition} onChange={(event) => setEditPosition(event.target.value)} maxLength={50} /></label>
            <label>Data de nascimento<input type="date" value={editDateOfBirth} onChange={(event) => setEditDateOfBirth(event.target.value)} /></label>
            <label>Telefone do atleta<input type="tel" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} maxLength={40} /></label>
            <label>Email do atleta<input type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} maxLength={254} /></label>
            <label>Contacto de emergência<input value={editEmergencyContactName} onChange={(event) => setEditEmergencyContactName(event.target.value)} maxLength={120} placeholder="Nome do contacto" /></label>
            <label>Telefone de emergência<input type="tel" value={editEmergencyContactPhone} onChange={(event) => setEditEmergencyContactPhone(event.target.value)} maxLength={40} placeholder="Telefone" /></label>
            <label>Encarregado (contacto interno)<input value={editGuardianName} onChange={(event) => setEditGuardianName(event.target.value)} maxLength={120} placeholder="Nome" /></label>
            <label>Telefone do encarregado<input type="tel" value={editGuardianPhone} onChange={(event) => setEditGuardianPhone(event.target.value)} maxLength={40} /></label>
            <label>Email do encarregado<input type="email" value={editGuardianEmail} onChange={(event) => setEditGuardianEmail(event.target.value)} maxLength={254} /></label>
            <label>N.º de inscrição federativa<input value={editFederationNumber} onChange={(event) => setEditFederationNumber(event.target.value)} maxLength={60} /></label>
            <label>Estado da inscrição<select value={editFederationStatus} onChange={(event) => setEditFederationStatus(event.target.value as typeof editFederationStatus)}><option value="pending">Por confirmar</option><option value="active">Ativa</option><option value="expired">Expirada</option><option value="suspended">Suspensa</option></select></label>
            <label>Validade da inscrição<input type="date" value={editRegistrationExpiresOn} onChange={(event) => setEditRegistrationExpiresOn(event.target.value)} /></label>
            <label>Validade do exame médico<input type="date" value={editMedicalExamExpiresOn} onChange={(event) => setEditMedicalExamExpiresOn(event.target.value)} /></label>
          </div>
          <p className="privacy-hint">Informação interna do clube, visível apenas à direção e aos treinadores com acesso a esta equipa.</p>
          <div className="form-actions">
            <button className="button button-primary" disabled={busyEdit}>{busyEdit ? "A guardar…" : "Guardar alterações"}</button>
            <button type="button" className="button button-secondary" onClick={() => setEditing(false)}>Cancelar</button>
          </div>
        </form>
        </ActionDialog>
      )}
      <section className="panel roster-panel">
        <div className="roster-toolbar"><div><p className="eyebrow">{teamSeason.teams?.name ?? "Equipa"}</p><h2>Jogadores</h2></div><span className="count-pill">{registrations.length}</span></div>
        {registrations.length === 0 ? (
          <EmptyState title="Ainda não há atletas no plantel" detail="Adiciona os primeiros jogadores para começares a gerir presenças e convocatórias." />
        ) : (
          <div className="roster-list">
            {registrations.map((item) => (
                <button className="roster-row" key={item.id} onClick={() => { setSelected(item); setEditing(false); setProfileTab("profile"); }}>
                <span className="shirt-number">{item.shirt_number ?? "—"}</span>
                <span className="roster-player"><strong>{item.athlete?.full_name ?? "Atleta"}</strong><small>{item.position || "Posição por definir"}</small></span>
                <span className={getAvailability(item) !== "available" ? "roster-status injured" : "roster-status"}>{getAvailabilityLabel(item)}</span><span className="row-chevron">›</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AgendaView({ client, calendarTeams, calendarRevision, clubWide, onOpenTeamEvent, teamSeason, onOpenTraining, canCreateTraining, canManageMatches, referenceTeams, onPrepareMatch, onPrepareTraining }: {
  client: SupabaseClient<any>; calendarTeams: TeamSeason[]; calendarRevision: number;
  clubWide: boolean;
  onOpenTeamEvent: (teamId: string, event: import("./TeamCalendar").CalendarEvent) => void;
  teamSeason: TeamSeason;
  onOpenTraining: (request: TrainingRequest) => void;
  canCreateTraining: boolean;
  canManageMatches: boolean;
  referenceTeams?: TeamSeason[];
  onPrepareMatch: (teamId: string, fixture: Fixture) => void;
  onPrepareTraining: (teamId: string, startsAt: string) => void;
}) {
  const [view, setView] = useState<"upcoming" | "reference">("upcoming");
  const teamName = teamSeason.teams?.name ?? "Equipa";

  return (
    <div className="page-stack">
      <PageTitle eyebrow={referenceTeams ? "Direção · Clube" : `Planeamento · ${teamName}`} title="Calendário" subtitle={referenceTeams ? "Todos os jogos e treinos do clube" : "Horários das equipas atribuídas"} action={canCreateTraining ? <button className="button button-primary" onClick={() => onOpenTraining({})}>＋ Criar treino</button> : undefined} />
      {referenceTeams && <div className="segmented-control" aria-label="Vista da agenda">
        <button className={view === "upcoming" ? "selected" : ""} onClick={() => setView("upcoming")}>Calendário geral</button>
        <button className={view === "reference" ? "selected" : ""} onClick={() => setView("reference")}>Referências do clube</button>
      </div>}
      {view === "reference" && referenceTeams ? <ClubCalendarView teams={referenceTeams} onPrepareMatch={onPrepareMatch} onPrepareTraining={onPrepareTraining} /> :
        <ClubCalendarEvents client={client} teams={calendarTeams} revision={calendarRevision} isClubWide={clubWide} canTraining={canCreateTraining} canMatches={canManageMatches} onOpen={onOpenTeamEvent} />}
    </div>
  );
}

function GamesView({
  matchRequest,
  onMatchHandled,
  fixtureRequest,
  onFixtureHandled,
  client,
  profile,
  session,
  teamSeason,
  registrations,
  matches,
  onCreated,
  setNotice,
}: {
  matchRequest: string | null;
  onMatchHandled: () => void;
  fixtureRequest: Fixture | null;
  onFixtureHandled: () => void;
  client: SupabaseClient<any>;
  profile: Profile;
  session: Session;
  teamSeason: TeamSeason;
  registrations: Registration[];
  matches: MatchRecord[];
  onCreated: () => void;
  setNotice: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [opponent, setOpponent] = useState("");
  const [competitionName, setCompetitionName] = useState("");
  const [kickoff, setKickoff] = useState("");
  const [fixtureDate, setFixtureDate] = useState("");
  const [isHome, setIsHome] = useState(true);
  const [venue, setVenue] = useState("");
  const [meetingPoint, setMeetingPoint] = useState("");
  const [arrival, setArrival] = useState("");
  const [equipmentNote, setEquipmentNote] = useState("");
  const [periodLength, setPeriodLength] = useState("45");
  const [busy, setBusy] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState<MatchRecord | null>(null);
  useEffect(() => {
    if (!matchRequest) return;
    const match = matches.find(item => item.id === matchRequest);
    if (match) { setSelectedMatch(match); onMatchHandled(); }
  }, [matchRequest, matches, onMatchHandled]);
  const [confirmMatch, setConfirmMatch] = useState<MatchRecord | null>(null);
  const [confirmTime, setConfirmTime] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [resultMatch, setResultMatch] = useState<MatchRecord | null>(null);
  const [resultHome, setResultHome] = useState("");
  const [resultAway, setResultAway] = useState("");
  const [dateMatch, setDateMatch] = useState<MatchRecord | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [timeConfirmed, setTimeConfirmed] = useState(true);
  function openDateEditor(match: MatchRecord) {
    const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(match.kickoff_at));
    const [day, time] = parts.split(" ");
    setEditDate(day); setEditTime(time); setTimeConfirmed(match.kickoff_time_confirmed !== false); setDateMatch(match);
  }
  async function saveMatchDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dateMatch || !editDate || (timeConfirmed && !editTime)) return;
    const local = editDate + "T" + (timeConfirmed ? editTime : "12:00");
    // Resolve Lisbon local time using the offset at the requested date.
    const approximate = new Date(local + "Z");
    const offsetPart = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Lisbon", timeZoneName: "shortOffset" }).formatToParts(approximate).find(p => p.type === "timeZoneName")?.value ?? "GMT";
    const offset = offsetPart === "GMT" ? 0 : Number(offsetPart.replace("GMT", ""));
    const kickoff = new Date(approximate.getTime() - offset * 3600000);
    if (!Number.isFinite(kickoff.getTime())) { setNotice("Data ou hora inválida."); return; }
    if (matches.some(m => m.id !== dateMatch.id && m.opponent.trim().toLowerCase() === dateMatch.opponent.trim().toLowerCase() && lisbonDay(m.kickoff_at) === editDate)) {
      setNotice("Já existe um jogo com este adversário nessa data."); return;
    }
    setBusy(true);
    const { error } = await client.from("matches").update({ kickoff_at: kickoff.toISOString(), kickoff_time_confirmed: timeConfirmed })
      .eq("id", dateMatch.id).eq("team_season_id", teamSeason.id);
    setBusy(false);
    if (error) { setNotice("Não foi possível alterar a data."); return; }
    setDateMatch(null); setNotice("Data do jogo atualizada."); onCreated();
  }
  const upcoming = matches.filter(match => isUpcomingMatch(match.kickoff_at, match.status));
  const past = matches.filter(match => !isUpcomingMatch(match.kickoff_at, match.status)).slice().reverse();
  async function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resultMatch || resultHome === "" || resultAway === "") return;
    const home = Number(resultHome), away = Number(resultAway);
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99) return;
    setBusy(true);
    const { error } = await client.from("matches").update({ home_score: home, away_score: away, status: "finished" })
      .eq("id", resultMatch.id).eq("team_season_id", teamSeason.id);
    setBusy(false);
    if (error) { setNotice("Não foi possível guardar o resultado."); return; }
    setResultMatch(null); setNotice("Resultado guardado no histórico."); onCreated();
  }

  async function confirmKickoff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmMatch || !confirmTime) return;
    const date = new Date(confirmMatch.kickoff_at);
    const [hours, minutes] = confirmTime.split(":").map(Number);
    date.setHours(hours, minutes, 0, 0);
    setBusy(true);
    const { error } = await client.from("matches").update({
      kickoff_at: date.toISOString(), kickoff_time_confirmed: true,
    }).eq("id", confirmMatch.id).eq("team_season_id", teamSeason.id);
    setBusy(false);
    if (error) { setNotice("Não foi possível confirmar a hora."); return; }
    setConfirmMatch(null); setConfirmTime(""); setNotice("Hora do jogo confirmada."); onCreated();
  }

  useEffect(() => {
    if (!fixtureRequest) return;
    setOpponent(fixtureRequest.opponent);
    setIsHome(fixtureRequest.home);
    setFixtureDate(fixtureRequest.date);
    setKickoff("");
    setShowForm(true);
    onFixtureHandled();
  }, [fixtureRequest, onFixtureHandled]);

  async function createMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kickoffValue = fixtureDate ? fixtureDate + "T" + kickoff : kickoff;
    if (!kickoffValue || !Number.isFinite(new Date(kickoffValue).getTime())) {
      setNotice("Indica uma data e hora válidas.");
      return;
    }
    if (matches.some(match => match.opponent.trim().toLocaleLowerCase("pt-PT") === opponent.trim().toLocaleLowerCase("pt-PT")
      && new Date(match.kickoff_at).toDateString() === new Date(kickoffValue).toDateString())) {
      setNotice("Já existe um jogo com este adversário nesta data.");
      return;
    }
    setBusy(true);
    setNotice("");
    let competitionId: string | null = null;
    if (competitionName.trim()) {
      const { data: competition, error: competitionError } = await client
        .from("competitions")
        .upsert(
          { team_season_id: teamSeason.id, name: competitionName.trim() },
          { onConflict: "team_season_id,name" },
        )
        .select("id")
        .single();
      if (competitionError) {
        setBusy(false);
        setNotice("Não foi possível guardar a competição.");
        return;
      }
      competitionId = competition.id;
    }

    const { error } = await client.from("matches").insert({
      team_season_id: teamSeason.id,
      competition_id: competitionId,
      opponent: opponent.trim(),
      is_home: isHome,
      kickoff_at: new Date(kickoffValue).toISOString(),
      kickoff_time_confirmed: true,
      venue: venue.trim() || null,
      meeting_point: meetingPoint.trim() || null,
      arrival_at: arrival ? new Date(arrival).toISOString() : null,
      equipment_note: equipmentNote.trim() || null,
      period_count: 2,
      period_length_minutes: Number(periodLength),
      created_by: profile.id,
    });
    setBusy(false);
    if (error) {
      setNotice("Não foi possível criar o jogo. Confirma as permissões e tenta novamente.");
      return;
    }
    setOpponent("");
    setCompetitionName("");
    setIsHome(true);
    setKickoff("");
    setFixtureDate("");
    setVenue("");
    setMeetingPoint("");
    setArrival("");
    setEquipmentNote("");
    setShowForm(false);
    setNotice("Jogo adicionado à agenda.");
    onCreated();
  }

  return (
    <div className="page-stack">
      {selectedMatch ? (
        <MatchDetail
          key={selectedMatch.id}
          client={client}
          profile={profile}
          session={session}
          match={matches.find(item => item.id === selectedMatch.id) ?? selectedMatch}
          teamName={teamSeason.teams?.name ?? "Equipa"}
          registrations={registrations}
          onBack={() => setSelectedMatch(null)}
          onUpdated={onCreated}
          setNotice={setNotice}
        />
      ) : (
        <>
          <PageTitle eyebrow="Competição" title="Jogos" subtitle="Preparação, convocatória e registo ao vivo" action={<button className="button button-primary" onClick={() => setShowForm((value) => !value)}>{showForm ? "Fechar" : "＋ Criar jogo"}</button>} />
          {showForm && (
            <ActionDialog label="Criar jogo" onClose={() => setShowForm(false)}>
            <form className="panel form-panel" onSubmit={(event) => void createMatch(event)}>
              <div className="panel-heading"><div><p className="eyebrow">Novo jogo</p><h2>Ficha da partida</h2></div></div>
              <div className="form-grid">
                <label>Adversário<input value={opponent} onChange={(event) => setOpponent(event.target.value)} required maxLength={120} /></label>
                <label>Competição<input value={competitionName} onChange={(event) => setCompetitionName(event.target.value)} placeholder="Opcional" maxLength={120} /></label>
                {fixtureDate ? <>
                  <label>Data<input type="date" value={fixtureDate} onChange={(event) => setFixtureDate(event.target.value)} required /></label>
                  <label>Hora por confirmar<input type="time" value={kickoff} onChange={(event) => setKickoff(event.target.value)} required /></label>
                </> : <label>Data e hora<input type="datetime-local" value={kickoff} onChange={(event) => setKickoff(event.target.value)} required /></label>}
                <label>Local da equipa<select value={isHome ? "home" : "away"} onChange={(event) => setIsHome(event.target.value === "home")}><option value="home">Casa</option><option value="away">Fora</option></select></label>
                <label>Local<input value={venue} onChange={(event) => setVenue(event.target.value)} maxLength={120} /></label>
                <label>Chegada da equipa<input type="datetime-local" value={arrival} onChange={(event) => setArrival(event.target.value)} /></label>
                <label>Ponto de encontro<input value={meetingPoint} onChange={(event) => setMeetingPoint(event.target.value)} maxLength={160} /></label>
                <label>Equipamento a usar<input value={equipmentNote} onChange={(event) => setEquipmentNote(event.target.value)} placeholder="Ex.: equipamento preto, caneleiras" maxLength={300} /></label>
                <label>Duração de cada parte (minutos)<input type="number" min="1" max="120" value={periodLength} onChange={(event) => setPeriodLength(event.target.value)} required /></label>
              </div>
              <p className="privacy-hint">A duração inicial é 2 × {periodLength || 45} min. O tempo efetivo do jogo é guardado ao terminar, incluindo compensação.</p>
              <button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "Guardar jogo"}</button>
            </form>
            </ActionDialog>
          )}
          <section className="panel games-panel">
            <div className="roster-toolbar"><div><p className="eyebrow">Época {teamSeason.seasons?.name}</p><h2>Próximos jogos</h2></div><span className="count-pill">{upcoming.length}</span></div>
            {upcoming.length === 0 ? (
              <EmptyState title="Ainda não há jogos" detail="Cria a primeira ficha de jogo para preparar a convocatória." />
            ) : (
              <div className="games-list">
                {upcoming.map((match) => match.kickoff_time_confirmed === false ? (
                  <div className="game-row" key={match.id}>
                    <span className="game-date"><strong>{formatShortDate(match.kickoff_at)}</strong><small>Hora por confirmar</small></span>
                    <span className="game-opponent"><small>{match.is_home ? "Casa" : "Fora"}</small><strong>{match.opponent}</strong><small>Local por definir</small></span>
                    <button className="button button-secondary button-small" onClick={() => { setConfirmMatch(match); setConfirmTime(""); }}>Confirmar hora</button>
                    <button className="button button-secondary button-small" onClick={() => openDateEditor(match)}>Alterar data</button>
                    <button className="text-button" onClick={() => setSelectedMatch(match)}>Abrir →</button>
                  </div>
                ) : (
                  <div className="game-row" key={match.id}>
                    <span className="game-date"><strong>{formatShortDate(match.kickoff_at)}</strong><small>{formatTime(match.kickoff_at)}</small></span>
                    <span className="game-opponent"><small>{match.is_home ? "Casa" : "Fora"}</small><strong>{match.is_home ? (teamSeason.teams?.name ?? "Equipa") + " vs. " + match.opponent : match.opponent + " vs. " + (teamSeason.teams?.name ?? "Equipa")}</strong><small>{match.venue || "Local por definir"}</small></span>
                    <span className={"status-badge status-" + match.status}>{match.status === "live" ? "Ao vivo" : match.status === "finished" ? "Terminado" : "Agendado"}</span>
                    <button className="button button-secondary button-small" onClick={() => openDateEditor(match)}>Alterar data</button>
                    <button className="text-button" onClick={() => setSelectedMatch(match)}>Abrir →</button>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="panel games-panel">
            <button type="button" className="button button-secondary" aria-expanded={showHistory} onClick={() => setShowHistory(v => !v)}>{showHistory ? "Fechar histórico" : "Histórico de jogos"} · {past.length}</button>
            {showHistory && <div className="games-list">{past.length === 0 && <p className="muted">Sem jogos anteriores.</p>}
              {past.map(match => <div className="game-row" key={match.id}>
                <span className="game-date">{formatShortDate(match.kickoff_at)}</span>
                <span className="game-opponent"><strong>{match.opponent}</strong><small>{match.status === "finished" ? match.home_score + " – " + match.away_score : "Resultado por registar"}</small></span>
                <button className="button button-secondary button-small" onClick={() => {
                  setResultMatch(match); setResultHome(match.status === "finished" ? String(match.home_score) : ""); setResultAway(match.status === "finished" ? String(match.away_score) : "");
                }}>Registar resultado</button>
                <button className="button button-secondary button-small" onClick={() => openDateEditor(match)}>Alterar data</button>
              </div>)}
            </div>}
          </section>
          {dateMatch && <ActionDialog label="Alterar data do jogo" onClose={() => setDateMatch(null)}>
            <form className="panel form-panel" onSubmit={event => void saveMatchDate(event)}>
              <h2>Alterar data do jogo</h2><p>{dateMatch.opponent}</p>
              <div className="form-grid">
                <label>Data<input type="date" required value={editDate} onChange={event => setEditDate(event.target.value)} /></label>
                <label>Hora<input type="time" required={timeConfirmed} disabled={!timeConfirmed} value={editTime} onChange={event => setEditTime(event.target.value)} /></label>
                <label><input type="checkbox" checked={timeConfirmed} onChange={event => setTimeConfirmed(event.target.checked)} /> Hora confirmada</label>
              </div>
              <button className="button button-primary" disabled={busy}>Guardar data</button>
            </form>
          </ActionDialog>}
          {resultMatch && <ActionDialog label="Resultado final" onClose={() => setResultMatch(null)}>
            <form className="panel form-panel" onSubmit={event => void saveResult(event)}>
              <h2>Resultado final</h2><p>{resultMatch.is_home ? (teamSeason.teams?.name ?? "Equipa") + " vs. " + resultMatch.opponent : resultMatch.opponent + " vs. " + (teamSeason.teams?.name ?? "Equipa")}</p>
              <div className="form-grid"><label>Golos da equipa da casa<input type="number" min="0" max="99" required value={resultHome} onChange={e => setResultHome(e.target.value)} /></label>
                <label>Golos da equipa visitante<input type="number" min="0" max="99" required value={resultAway} onChange={e => setResultAway(e.target.value)} /></label></div>
              <button className="button button-primary" disabled={busy}>Guardar resultado</button>
            </form>
          </ActionDialog>}
          {confirmMatch && <ActionDialog label="Confirmar hora do jogo" onClose={() => setConfirmMatch(null)}>
            <form className="panel form-panel" onSubmit={event => void confirmKickoff(event)}>
              <div className="panel-heading"><div><p className="eyebrow">{confirmMatch.opponent}</p><h2>Confirmar hora</h2></div></div>
              <div className="form-grid"><label>Hora de início<input type="time" required value={confirmTime} onChange={event => setConfirmTime(event.target.value)} /></label></div>
              <button className="button button-primary" disabled={busy}>Guardar hora</button>
            </form>
          </ActionDialog>}
        </>
      )}
    </div>
  );
}

function SquadPrintPreview({ document: squad, onClose }: { document: SquadDocument; onClose: () => void }) {
  function print() {
    const body = window.document.body;
    body.classList.add("printing-squad");
    const reset = () => body.classList.remove("printing-squad");
    window.addEventListener("afterprint", reset, { once: true });
    try { window.print(); } finally { window.setTimeout(reset, 120000); }
  }
  return createPortal(<div className="squad-preview-overlay">
    <div className="squad-preview-controls">
      <button className="button button-primary" onClick={print}>Imprimir</button>
      <button className="button button-secondary" onClick={() => downloadSquadPdf(squad)}>Descarregar PDF</button>
      <button className="button button-secondary" onClick={onClose}>Fechar</button>
    </div>
    <article className="squad-preview-paper">
      <header className="squad-paper-header"><img src="/gd-gemeos-logo.png" alt="" /><div><p>Grupo Desportivo de Gémeos</p><h1>Convocatória</h1><span>{squad.title}</span></div></header>
      <section className="squad-paper-details"><h2>Informações do jogo</h2>{squad.details.map((detail, i) => <p key={i}>{detail}</p>)}</section>
      <h2>Atletas convocados · {squad.players.length}</h2>
      <table><thead><tr><th>N.º</th><th>Atleta</th></tr></thead>
        <tbody>{squad.players.map((player, i) => <tr key={i}><td>{player.number}</td><td>{player.name}</td></tr>)}</tbody>
      </table>
    </article>
  </div>, window.document.body);
}

function MatchDetail({
  client,
  profile,
  session,
  match,
  teamName,
  registrations,
  onBack,
  onUpdated,
  setNotice,
}: {
  client: SupabaseClient<any>;
  profile: Profile;
  session: Session;
  match: MatchRecord;
  teamName: string;
  registrations: Registration[];
  onBack: () => void;
  onUpdated: () => void;
  setNotice: (message: string) => void;
}) {
  const [events, setEvents] = useState<MatchEventRecord[]>([]);
  const [queued, setQueued] = useState<OfflineMatchEvent[]>([]);
  const [squad, setSquad] = useState<SquadRecord[]>([]);
  const [printPreview, setPrintPreview] = useState(false);
  const [squadSearch, setSquadSearch] = useState("");
  const [squadFilter, setSquadFilter] = useState<"all" | "selected" | "available">("all");
  const [athleteId, setAthleteId] = useState("");
  const [incomingId, setIncomingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState<ClockState>(() => readClock(match.id));
  const [clockNow, setClockNow] = useState(Date.now());
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState(false);
  const [localStatus, setLocalStatus] = useState<MatchRecord["status"]>(() => readPendingStatus(match.id)?.status ?? match.status);
  const [actualDuration, setActualDuration] = useState<number | null>(() => readPendingStatus(match.id)?.actualDurationSeconds ?? match.actual_duration_seconds);
  const [editingEventId, setEditingEventId] = useState("");
  const [eventCorrection, setEventCorrection] = useState({ minute: "", eventType: "goal" as OfflineMatchEvent["eventType"], athleteRegistrationId: "", relatedRegistrationId: "" });

  const allEvents = useMemo<MatchEventRecord[]>(
    () => [
      ...events,
      ...queued.map((event, index) => ({
        id: event.id,
        sequence_number: Number.MAX_SAFE_INTEGER - queued.length + index,
        elapsed_seconds: event.elapsedSeconds,
        event_type: event.eventType,
        athlete_registration_id: event.athleteRegistrationId,
        related_registration_id: event.relatedRegistrationId,
        note: event.note,
        queuedAt: event.queuedAt,
      })),
    ].sort((a, b) => a.elapsed_seconds - b.elapsed_seconds || a.sequence_number - b.sequence_number),
    [events, queued],
  );
  const plannedDuration = match.period_count * match.period_length_minutes * 60;
  const elapsedNow = clock.elapsedSeconds + (clock.startedAt ? Math.max(0, Math.floor((clockNow - clock.startedAt) / 1000)) : 0);
  const durationForStats = localStatus === "finished"
    ? Math.max(actualDuration ?? plannedDuration, maxEventTime(allEvents))
    : Math.max(elapsedNow, maxEventTime(allEvents));
  const calledIds = new Set(squad.map((item) => item.registration_id));
  const starters = squad.filter((item) => item.squad_role === "starter").map((item) => ({ athleteId: item.registration_id, starter: true }));
  const substitutions = allEvents
    .filter((event) => event.event_type === "substitution" && event.athlete_registration_id && event.related_registration_id)
    .map((event) => ({
      elapsedSeconds: event.elapsed_seconds,
      outgoingAthleteId: event.athlete_registration_id as string,
      incomingAthleteId: event.related_registration_id as string,
      sequence: event.sequence_number,
    }));
  const minutesByPlayer = useMemo(() => {
    try {
      return calculatePlayedSeconds(
        registrations.filter((registration) => calledIds.has(registration.id)).map((registration) => ({
          athleteId: registration.id,
          starter: starters.some((starter) => starter.athleteId === registration.id),
        })),
        substitutions,
        Math.max(1, durationForStats),
      );
    } catch {
      return {};
    }
  }, [registrations, squad, allEvents, durationForStats]);

  const activeOnField = useMemo(() => {
    const active = new Set(squad.filter((item) => item.squad_role === "starter").map((item) => item.registration_id));
    for (const event of allEvents) {
      if (event.event_type === "substitution" && event.athlete_registration_id && event.related_registration_id) {
        active.delete(event.athlete_registration_id);
        active.add(event.related_registration_id);
      }
    }
    return active;
  }, [squad, allEvents]);

  useEffect(() => {
    let active = true;
    async function loadMatch() {
      const [eventResult, squadResult, noteResult] = await Promise.all([
        client.from("match_events").select("id, sequence_number, elapsed_seconds, event_type, athlete_registration_id, related_registration_id, note").eq("match_id", match.id).order("elapsed_seconds").order("sequence_number"),
        client.from("match_squad").select("registration_id, squad_role, is_captain").eq("match_id", match.id),
        client.from("match_notes").select("coach_note").eq("match_id", match.id).eq("created_by", profile.id).maybeSingle(),
      ]);
      if (!active) return;
      if (eventResult.error || squadResult.error) {
        const cached = !navigator.onLine
          ? readLocalCache<{ events: MatchEventRecord[]; squad: SquadRecord[] }>("gd-match-data-" + match.id)
          : null;
        if (cached) {
          setEvents(cached.events);
          setSquad(cached.squad);
          setNotice("Sem ligação. A mostrar a última ficha guardada neste dispositivo.");
        } else {
          setEvents([]);
          setSquad([]);
          setNotice("Não foi possível carregar toda a ficha do jogo.");
        }
      } else {
        const nextEvents = (eventResult.data ?? []) as MatchEventRecord[];
        const nextSquad = (squadResult.data ?? []) as SquadRecord[];
        setEvents(nextEvents);
        setSquad(nextSquad);
        cacheMatchData(match.id, nextEvents, nextSquad);
      }
      setNote(noteResult.data?.coach_note ?? "");
      const pending = await readQueuedMatchEvents(match.id, session.user.id).catch(() => []);
      if (active) setQueued(pending);
    }
    void loadMatch();
    return () => { active = false; };
  }, [client, match.id, profile.id, setNotice]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function syncWhenOnline() {
      if (navigator.onLine) {
        void syncQueue();
        void syncPendingStatus();
      }
    }
    window.addEventListener("online", syncWhenOnline);
    if (navigator.onLine) {
      void syncQueue();
      void syncPendingStatus();
    }
    return () => window.removeEventListener("online", syncWhenOnline);
  }, [match.id]);

  function persistClock(next: ClockState) {
    setClock(next);
    writeLocalCache("gd-match-clock-" + match.id, next);
  }

  async function syncQueue() {
    try {
      const synced = await flushQueuedMatchEvents(async (event) => {
        const { error } = await client.from("match_events").upsert({
          match_id: event.matchId,
          local_event_id: event.id,
          elapsed_seconds: event.elapsedSeconds,
          event_type: event.eventType,
          athlete_registration_id: event.athleteRegistrationId,
          related_registration_id: event.relatedRegistrationId,
          note: event.note,
          created_by: session.user.id,
        }, { onConflict: "match_id,local_event_id", ignoreDuplicates: true });
        if (error) throw error;
      }, match.id, session.user.id);
      if (synced > 0 || queued.length > 0) {
        const { data, error: refreshError } = await client.from("match_events").select("id, sequence_number, elapsed_seconds, event_type, athlete_registration_id, related_registration_id, note").eq("match_id", match.id).order("elapsed_seconds").order("sequence_number");
        if (refreshError) {
          setNotice("Os eventos foram sincronizados, mas não foi possível atualizar a ficha. Volta a abrir o jogo quando houver ligação.");
          return;
        }
        const nextEvents = (data ?? []) as MatchEventRecord[];
        setEvents(nextEvents);
        cacheMatchData(match.id, nextEvents, squad);
        setQueued(await readQueuedMatchEvents(match.id, session.user.id));
        if (synced > 0) setNotice(synced + (synced === 1 ? " evento sincronizado." : " eventos sincronizados."));
        onUpdated();
      }
    } catch {
      setNotice("O evento ficou guardado neste telemóvel e será sincronizado quando a ligação regressar.");
    }
  }

  async function syncPendingStatus() {
    const pending = readPendingStatus(match.id);
    if (!pending) return;
    const { error } = await client.from("matches").update({
      status: pending.status,
      actual_duration_seconds: pending.actualDurationSeconds,
    }).eq("id", match.id);
    if (error) return;
    removeLocalCache("gd-match-status-" + match.id);
    setLocalStatus(pending.status);
    setActualDuration(pending.actualDurationSeconds);
    onUpdated();
    setNotice("Estado do jogo sincronizado.");
  }

  async function recordEvent(
    eventType: OfflineMatchEvent["eventType"],
    actorId: string | null,
    relatedId: string | null = null,
  ) {
    if (eventType !== "note" && eventType !== "opponent_goal" && !actorId) {
      setNotice("Seleciona primeiro o atleta associado ao evento.");
      return;
    }
    if (eventType === "substitution" && (!relatedId || relatedId === actorId)) {
      setNotice("Seleciona dois atletas diferentes para a substituição.");
      return;
    }
    if (actorId && !calledIds.has(actorId)) {
      setNotice("O atleta tem de pertencer à convocatória deste jogo.");
      return;
    }
    if (eventType === "substitution" && actorId && !activeOnField.has(actorId)) {
      setNotice("O atleta que sai tem de estar em campo.");
      return;
    }
    if (eventType === "substitution" && relatedId && activeOnField.has(relatedId)) {
      setNotice("O atleta que entra já está em campo.");
      return;
    }
    try {
      const saved = await queueMatchEvent({
        ownerId: session.user.id,
        matchId: match.id,
        eventType,
        elapsedSeconds: elapsedNow,
        athleteRegistrationId: actorId,
        relatedRegistrationId: relatedId,
        note: null,
      });
      setQueued((current) => [...current, saved]);
      if (eventType === "substitution" && relatedId) {
        setAthleteId(relatedId);
        setIncomingId("");
      }
      setNotice(navigator.onLine ? "Evento guardado. A sincronizar…" : "Evento guardado neste telemóvel.");
      if (navigator.onLine) void syncQueue();
    } catch {
      setNotice("Não foi possível guardar o evento neste dispositivo.");
    }
  }

  function beginEventCorrection(event: MatchEventRecord) {
    setEditingEventId(event.id);
    setEventCorrection({
      minute: String(Math.floor(event.elapsed_seconds / 60)), eventType: event.event_type,
      athleteRegistrationId: event.athlete_registration_id ?? "", relatedRegistrationId: event.related_registration_id ?? "",
    });
  }

  async function saveEventCorrection(event: MatchEventRecord) {
    const correction = prepareMatchEventCorrection(eventCorrection, calledIds);
    if (correction.error || !correction.changes) { setNotice(correction.error ?? "Correção inválida."); return; }
    const changes = { ...correction.changes, note: event.note };
    if (event.queuedAt) {
      try {
        await updateQueuedMatchEvent(event.id, changes);
        setQueued(await readQueuedMatchEvents(match.id, session.user.id));
      } catch { setNotice("Não foi possível corrigir o evento que aguarda sincronização."); return; }
    } else {
      const { error } = await client.from("match_events").update({
        elapsed_seconds: changes.elapsedSeconds, event_type: changes.eventType,
        athlete_registration_id: changes.athleteRegistrationId,
        related_registration_id: changes.relatedRegistrationId,
      }).eq("id", event.id);
      if (error) { setNotice("Não foi possível corrigir o evento. Confirma a ligação e as permissões."); return; }
      const { data, error: refreshError } = await client.from("match_events").select("id, sequence_number, elapsed_seconds, event_type, athlete_registration_id, related_registration_id, note").eq("match_id", match.id).order("elapsed_seconds").order("sequence_number");
      if (refreshError) {
        setEditingEventId("");
        setNotice("Evento corrigido, mas não foi possível atualizar a ficha. Volta a abrir o jogo.");
        return;
      }
      const nextEvents = (data ?? []) as MatchEventRecord[];
      setEvents(nextEvents);
      cacheMatchData(match.id, nextEvents, squad);
      onUpdated();
    }
    setEditingEventId("");
    setNotice("Evento corrigido.");
  }

  async function deleteMatchEvent(event: MatchEventRecord) {
    if (!window.confirm("Queres mesmo eliminar este evento?")) return;
    if (event.queuedAt) {
      try { await removeQueuedMatchEvent(event.id); setQueued(await readQueuedMatchEvents(match.id, session.user.id)); }
      catch { setNotice("Não foi possível remover o evento pendente."); return; }
    } else {
      const { error } = await client.from("match_events").delete().eq("id", event.id);
      if (error) { setNotice("Não foi possível eliminar o evento."); return; }
      const nextEvents = events.filter((item) => item.id !== event.id);
      setEvents(nextEvents);
      cacheMatchData(match.id, nextEvents, squad);
      onUpdated();
    }
    setNotice("Evento removido e resultado atualizado.");
  }

  async function updateSquad(registrationId: string, role: string) {
    const player = registrations.find((item) => item.id === registrationId);
    const alreadyCalled = squad.some((item) => item.registration_id === registrationId);
    const selectable = Boolean(player && !player.injured && player.availability?.status !== "unavailable");
    if (role && !alreadyCalled && !selectable) {
      setNotice("Este atleta está indisponível ou lesionado e não pode ser convocado.");
      return;
    }
    const alreadyStarter = squad.some((item) => item.registration_id === registrationId && item.squad_role === "starter");
    const currentStarterCount = squad.filter((item) => item.squad_role === "starter").length;
    if (role === "starter" && !alreadyStarter && currentStarterCount >= 11) {
      setNotice("O onze inicial só pode ter 11 atletas.");
      return;
    }
    setBusy(true);
    let result;
    if (!role) {
      result = await client.from("match_squad").delete().eq("match_id", match.id).eq("registration_id", registrationId);
    } else {
      result = await client.from("match_squad").upsert(
        { match_id: match.id, registration_id: registrationId, squad_role: role, is_captain: role === "starter" && (squad.find((item) => item.registration_id === registrationId)?.is_captain ?? false) },
        { onConflict: "match_id,registration_id" },
      );
    }
    setBusy(false);
    if (result.error) {
      setNotice("Não foi possível atualizar a convocatória.");
      return;
    }
    const { data, error: refreshError } = await client.from("match_squad").select("registration_id, squad_role, is_captain").eq("match_id", match.id);
    if (refreshError) { setNotice("Convocatória guardada, mas não foi possível atualizar a ficha. Volta a abrir o jogo."); return; }
    const nextSquad = (data ?? []) as SquadRecord[];
    setSquad(nextSquad);
    cacheMatchData(match.id, events, nextSquad);
    setNotice("Convocatória atualizada.");
  }

  async function callVisiblePlayers() {
    const query = squadSearch.trim().toLocaleLowerCase("pt-PT");
    const candidates = registrations.filter(player => !squad.some(entry => entry.registration_id === player.id)
      && canCallPlayer(player)
      && (!query || ((player.athlete?.full_name ?? "") + " " + (player.shirt_number ?? "")).toLocaleLowerCase("pt-PT").includes(query)));
    if (!candidates.length || busy) return;
    if (!window.confirm("Convocar os " + candidates.length + " atletas disponíveis apresentados?")) return;
    setBusy(true);
    try {
      // Ignore existing rows to preserve roles set concurrently by another staff member.
      const result = await client.from("match_squad").upsert(candidates.map(player => ({
        match_id: match.id, registration_id: player.id, squad_role: "called_up", is_captain: false,
      })), { onConflict: "match_id,registration_id", ignoreDuplicates: true });
      if (result.error) throw result.error;
      const refreshed = await client.from("match_squad").select("registration_id, squad_role, is_captain").eq("match_id", match.id);
      if (refreshed.error) throw refreshed.error;
      const next = (refreshed.data ?? []) as SquadRecord[];
      setSquad(next); cacheMatchData(match.id, events, next);
      setNotice("Convocatória atualizada.");
    } catch { setNotice("Não foi possível confirmar a gravação. Atualiza a convocatória antes de repetir."); }
    finally { setBusy(false); }
  }

  async function toggleCaptain(registrationId: string, isCaptain: boolean) {
    const current = squad.find((item) => item.registration_id === registrationId);
    if (!current) return;
    const result = isCaptain
      ? await client.rpc("set_match_captain", { target_match_id: match.id, target_registration_id: registrationId })
      : await client.from("match_squad").update({ is_captain: false }).eq("match_id", match.id).eq("registration_id", registrationId);
    const error = result.error;
    if (error) {
      setNotice("Não foi possível atualizar o capitão.");
      return;
    }
    const { data, error: refreshError } = await client.from("match_squad").select("registration_id, squad_role, is_captain").eq("match_id", match.id);
    if (refreshError) { setNotice("Capitão atualizado, mas não foi possível atualizar a ficha. Volta a abrir o jogo."); return; }
    const nextSquad = (data ?? []) as SquadRecord[];
    setSquad(nextSquad);
    cacheMatchData(match.id, events, nextSquad);
  }

  function squadDocument(): SquadDocument {
    return {
      title: teamName,
      details: [
        match.is_home ? teamName + " vs. " + match.opponent : match.opponent + " vs. " + teamName,
        new Date(match.kickoff_at).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Lisbon" }) + " · " + (match.kickoff_time_confirmed === false ? "Hora por confirmar" : formatTime(match.kickoff_at)),
        ...(match.venue ? ["Local: " + match.venue] : []),
        ...(match.arrival_at ? ["Concentração: " + formatTime(match.arrival_at)] : []),
        ...(match.meeting_point ? ["Ponto de encontro: " + match.meeting_point] : []),
        ...(match.equipment_note ? ["Equipamento: " + match.equipment_note] : []),
      ],
      players: registrations.filter(player => squad.some(entry => entry.registration_id === player.id))
        .sort((a,b) => (a.shirt_number ?? 999) - (b.shirt_number ?? 999) || (a.athlete?.full_name ?? "").localeCompare(b.athlete?.full_name ?? "", "pt-PT"))
        .map(player => ({ number: String(player.shirt_number ?? "—"), name: player.athlete?.full_name ?? "Atleta", role: "Convocado" })),
    };
  }
  async function copySquadToWhatsApp() {
    const selected = registrations
      .filter((player) => squad.some((item) => item.registration_id === player.id))
      .sort((a, b) => (a.shirt_number ?? 999) - (b.shirt_number ?? 999)
        || (a.athlete?.full_name ?? "").localeCompare(b.athlete?.full_name ?? "", "pt-PT"));
    if (selected.length === 0) {
      setNotice("Seleciona pelo menos um atleta para copiar a convocatória.");
      return;
    }
    const date = new Date(match.kickoff_at).toLocaleDateString("pt-PT", { weekday: "long", day: "2-digit", month: "long" });
    const lines = [
      `📋 *Convocatória · ${teamName}*`,
      `⚽ ${match.is_home ? `${teamName} vs. ${match.opponent}` : `${match.opponent} vs. ${teamName}`}`,
      `📅 ${date} · ${match.kickoff_time_confirmed === false ? "Hora por confirmar" : formatTime(match.kickoff_at)}`,
      match.arrival_at ? `🕒 Concentração: ${formatTime(match.arrival_at)}` : "",
      match.meeting_point ? `📍 Encontro: ${match.meeting_point}` : "",
      match.venue ? `🏟️ Local: ${match.venue}` : "",
      match.equipment_note ? `🎒 Equipamento: ${match.equipment_note}` : "",
      "",
      ...selected.map(player => `${player.shirt_number ? `#${player.shirt_number} ` : ""}${player.athlete?.full_name ?? "Atleta"}`),
    ].filter(Boolean).join("\n");
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(lines);
      else {
        const area = document.createElement("textarea");
        area.value = lines;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        if (!copied) throw new Error("clipboard unavailable");
      }
      setNotice("Convocatória copiada. Já podes colá-la no WhatsApp.");
    } catch {
      setNotice("Não foi possível copiar. Verifica as permissões do navegador e tenta novamente.");
    }
  }

  async function changeStatus(status: MatchRecord["status"]) {
    const newActualDuration = status === "finished" ? elapsedNow : actualDuration;
    if (!navigator.onLine) {
      writeLocalCache("gd-match-status-" + match.id, { status, actualDurationSeconds: newActualDuration });
      setLocalStatus(status);
      setActualDuration(newActualDuration);
      if (status === "finished" && clock.startedAt) {
        persistClock({ elapsedSeconds: elapsedNow, startedAt: null });
      }
      setNotice("Estado guardado neste telemóvel. Será sincronizado quando a ligação regressar.");
      return;
    }
    const { error } = await client.from("matches").update({
      status,
      actual_duration_seconds: newActualDuration,
    }).eq("id", match.id);
    if (error) {
      setNotice("Não foi possível atualizar o estado do jogo.");
      return;
    }
    if (status === "finished" && clock.startedAt) {
      persistClock({ elapsedSeconds: elapsedNow, startedAt: null });
    }
    removeLocalCache("gd-match-status-" + match.id);
    setLocalStatus(status);
    setActualDuration(newActualDuration);
    onUpdated();
    setNotice(status === "live" ? "Jogo iniciado." : "Jogo terminado.");
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavedNote(false);
    const { error } = await client.from("match_notes").upsert(
      { match_id: match.id, created_by: profile.id, coach_note: note },
      { onConflict: "match_id,created_by" },
    );
    if (error) setNotice("Não foi possível guardar as notas.");
    else {
      setSavedNote(true);
      setNotice("Notas guardadas.");
    }
  }

  const resolvedScore = resolveMatchScore(match, allEvents, localStatus === "finished" && match.status !== "finished" ? "live" : localStatus);
  const score = resolvedScore.home + " – " + resolvedScore.away;
  const clubScoreTeam = <div className="score-team"><span className="crest"><img className="crest-logo-image" src="/gd-gemeos-logo.png" alt="" /></span><strong>{teamName}</strong></div>;
  const opponentScoreTeam = <div className="score-team opponent"><span className="crest crest-opponent">{initials(match.opponent)}</span><strong>{match.opponent}</strong></div>;

  return (
    <div className="match-detail-page">
      <button className="back-button" onClick={onBack}>← <span>Voltar aos jogos</span></button>
      <section className="match-hero">
        <div className="match-hero-top">
          <div><p className="eyebrow">{match.is_home ? "Jogo em casa" : "Jogo fora"} · {formatLongDate(new Date(match.kickoff_at))}</p><h1>{match.is_home ? <>{teamName} <span>vs.</span> {match.opponent}</> : <>{match.opponent} <span>vs.</span> {teamName}</>}</h1><p className="muted">{match.venue || "Local por definir"}{match.arrival_at ? " · Concentração: " + formatTime(match.arrival_at) : ""}{match.meeting_point ? " · Encontro: " + match.meeting_point : ""}{match.equipment_note ? " · Equipamento: " + match.equipment_note : ""}</p></div>
          <span className={"status-badge status-" + localStatus}>{localStatus === "live" ? "Ao vivo" : localStatus === "finished" ? "Terminado" : "Agendado"}</span>
        </div>
        <div className="match-score-row">
          {match.is_home ? clubScoreTeam : opponentScoreTeam}
          <div className="score-center"><strong>{score}</strong><small>{localStatus === "finished" ? "Resultado final" : formatClock(elapsedNow)}</small></div>
          {match.is_home ? opponentScoreTeam : clubScoreTeam}
        </div>
        <div className="match-controls">
          {localStatus === "scheduled" && <button className="button button-primary" onClick={() => { if (!clock.startedAt) persistClock({ elapsedSeconds: elapsedNow, startedAt: Date.now() }); void changeStatus("live"); }}>▶ Iniciar jogo</button>}
          {localStatus === "live" && <>
            <button className="button button-secondary" onClick={() => persistClock({ elapsedSeconds: elapsedNow, startedAt: clock.startedAt ? null : Date.now() })}>{clock.startedAt ? "Ⅱ Pausar relógio" : "▶ Retomar relógio"}</button>
            <button className="button button-primary" onClick={() => void changeStatus("finished")}>Terminar jogo</button>
          </>}
        </div>
      </section>

      <section className="panel match-events-panel">
        <div className="panel-heading"><div><p className="eyebrow">Registo ao vivo</p><h2>Eventos do jogo</h2></div><span className="connection-status"><span className={navigator.onLine ? "status-dot online" : "status-dot offline"} />{queued.length ? queued.length + " por sincronizar" : navigator.onLine ? "Sincronizado" : "Sem ligação"}</span></div>
        <div className="event-entry">
          <label>Atleta<select value={athleteId} onChange={(event) => setAthleteId(event.target.value)}><option value="">Escolher atleta em campo</option>{registrations.filter((item) => activeOnField.has(item.id)).map((item) => <option key={item.id} value={item.id}>{item.shirt_number ? "#" + item.shirt_number + " · " : ""}{item.athlete?.full_name}</option>)}</select></label>
          <div className="live-buttons">
            <button className="event-button goal" disabled={localStatus !== "live"} onClick={() => void recordEvent("goal", athleteId || null)}>⚽<span>Golo</span></button>
            <button className="event-button card" disabled={localStatus !== "live"} onClick={() => void recordEvent("own_goal", athleteId || null)}>↘<span>Autogolo</span></button>
            <button className="event-button red-card" disabled={localStatus !== "live"} onClick={() => void recordEvent("opponent_goal", null)}>⚽<span>Golo adversário</span></button>
            <button className="event-button goal" disabled={localStatus !== "live"} onClick={() => void recordEvent("assist", athleteId || null)}>＋<span>Assistência</span></button>
            <button className="event-button card" disabled={localStatus !== "live"} onClick={() => void recordEvent("yellow_card", athleteId || null)}>🟨<span>Amarelo</span></button>
            <button className="event-button red-card" disabled={localStatus !== "live"} onClick={() => void recordEvent("red_card", athleteId || null)}>🟥<span>Vermelho</span></button>
          </div>
          <div className="substitution-entry">
            <label>Entra<select value={incomingId} onChange={(event) => setIncomingId(event.target.value)}><option value="">Escolher suplente</option>{registrations.filter((item) => calledIds.has(item.id) && !activeOnField.has(item.id)).map((item) => <option key={item.id} value={item.id}>{item.shirt_number ? "#" + item.shirt_number + " · " : ""}{item.athlete?.full_name}</option>)}</select></label>
            <button className="button button-secondary" disabled={localStatus !== "live"} onClick={() => void recordEvent("substitution", athleteId || null, incomingId || null)}>↔ Substituição</button>
          </div>
        </div>
        <div className="event-log">
          {allEvents.length === 0 ? <EmptyState title="Sem eventos registados" detail="Durante o jogo, usa os botões grandes para registar golos, cartões e substituições." /> : allEvents.slice().reverse().map((event) => (
            <div className="match-event-record" key={event.id}>
              <div className="event-log-row">
                <span className="event-minute">{formatClock(event.elapsed_seconds)}</span>
                <span className={"event-log-icon event-" + event.event_type}>{eventIcon(event.event_type)}</span>
                <span><strong>{eventLabel(event.event_type)}</strong><small>{event.event_type === "opponent_goal" ? "Adversário" : playerName(registrations, event.athlete_registration_id)}{event.event_type === "substitution" ? " ↔ " + playerName(registrations, event.related_registration_id) : ""}</small></span>
                {event.queuedAt && <span className="pending-tag">Por sincronizar</span>}
                <button type="button" className="text-button" onClick={() => editingEventId === event.id ? setEditingEventId("") : beginEventCorrection(event)}>Corrigir</button>
                <button type="button" className="text-button danger-text" onClick={() => void deleteMatchEvent(event)}>Eliminar</button>
              </div>
              {editingEventId === event.id && <form className="event-correction-form" onSubmit={(submitEvent) => { submitEvent.preventDefault(); void saveEventCorrection(event); }}>
                <label>Minuto<input type="number" min="0" max="300" value={eventCorrection.minute} onChange={(change) => setEventCorrection({ ...eventCorrection, minute: change.target.value })} required /></label>
                <label>Evento<select value={eventCorrection.eventType} onChange={(change) => setEventCorrection({ ...eventCorrection, eventType: change.target.value as OfflineMatchEvent["eventType"] })}>{[["goal", "Golo"], ["own_goal", "Autogolo"], ["opponent_goal", "Golo adversário"], ["assist", "Assistência"], ["yellow_card", "Cartão amarelo"], ["red_card", "Cartão vermelho"], ["substitution", "Substituição"], ["note", "Nota"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label>Atleta<select value={eventCorrection.athleteRegistrationId} onChange={(change) => setEventCorrection({ ...eventCorrection, athleteRegistrationId: change.target.value })}><option value="">Sem atleta</option>{registrations.map((player) => <option key={player.id} value={player.id}>{player.shirt_number ? `#${player.shirt_number} · ` : ""}{player.athlete?.full_name}</option>)}</select></label>
                {eventCorrection.eventType === "substitution" && <label>Atleta que entra<select value={eventCorrection.relatedRegistrationId} onChange={(change) => setEventCorrection({ ...eventCorrection, relatedRegistrationId: change.target.value })}><option value="">Escolher atleta</option>{registrations.map((player) => <option key={player.id} value={player.id}>{player.shirt_number ? `#${player.shirt_number} · ` : ""}{player.athlete?.full_name}</option>)}</select></label>}
                <div><button className="button button-primary button-small">Guardar correção</button><button type="button" className="button button-secondary button-small" onClick={() => setEditingEventId("")}>Cancelar</button></div>
              </form>}
            </div>
          ))}
        </div>
      </section>

      <section className="panel match-squad-panel">
        <div className="panel-heading"><div><p className="eyebrow">Antes do apito</p><h2>Convocar atletas</h2></div><span className="count-pill">{squad.length} convocados</span></div>
        <p className="privacy-hint">Seleciona os jogadores para este jogo. Podes consultar e partilhar a convocatória depois de escolheres os atletas.</p>
        {registrations.length === 0 ? <EmptyState title="Plantel vazio" detail="Adiciona atletas antes de preparar a convocatória." /> : <div className="squad-builder">
          <div className="squad-builder-tools">
            <label>Pesquisar jogador<input type="search" placeholder="Nome ou número" value={squadSearch} onChange={event => setSquadSearch(event.target.value)} /></label>
            <div className="squad-filter" aria-label="Filtrar jogadores">
              {([["all", "Todos"], ["selected", "Convocados"], ["available", "Por convocar"]] as const).map(([key,label]) =>
                <button type="button" key={key} aria-pressed={squadFilter === key} onClick={() => setSquadFilter(key)}>{label}</button>)}
            </div>
          </div>
          <button type="button" className="button button-secondary" disabled={busy || squadFilter === "selected"} onClick={() => void callVisiblePlayers()}>Convocar disponíveis apresentados</button>
          <div className="squad-list">
            {registrations.filter(player => {
              const selected = squad.some(item => item.registration_id === player.id);
              const query = squadSearch.trim().toLocaleLowerCase("pt-PT");
              return (squadFilter === "all" || (squadFilter === "selected" ? selected : !selected))
                && (!query || ((player.athlete?.full_name ?? "") + " " + (player.shirt_number ?? "")).toLocaleLowerCase("pt-PT").includes(query));
            }).map(player => {
              const entry = squad.find(item => item.registration_id === player.id);
              const selectable = !player.injured && player.availability?.status !== "unavailable";
              return <div className="squad-builder-row" key={player.id}>
                <span className="shirt-number">{player.shirt_number ?? "—"}</span>
                <span className="squad-player-name"><strong>{player.athlete?.full_name ?? "Atleta"}</strong><small>{!selectable ? "Lesionado / indisponível" : player.position || "Posição por definir"}</small></span>
                <button type="button" className="button button-secondary button-small" aria-pressed={!!entry} disabled={busy || (!selectable && !entry)}
                  onClick={() => void updateSquad(player.id, entry ? "" : "called_up")}>{entry ? "Retirar" : "Convocar"}</button>
              </div>;
            })}
          </div>
        </div>}
        {!!squad.length && <div className="squad-share-summary">
          <h3>Convocatória preparada</h3>
          <p className="muted">{squad.length} atletas selecionados. A lista partilhada inclui apenas nomes e números.</p>
          <div className="squad-tools"><div className="squad-print-actions">
            <button className="button button-secondary button-small" type="button" disabled={!squad.length} onClick={() => void copySquadToWhatsApp()}>Copiar para WhatsApp</button>
            <button className="button button-secondary button-small" type="button" disabled={!squad.length} onClick={() => setPrintPreview(true)}>Imprimir convocatória</button>
            <button className="button button-secondary button-small" type="button" disabled={!squad.length} onClick={() => downloadSquadPdf(squadDocument())}>Descarregar PDF</button>
          </div></div>
        </div>
        {printPreview && squad.length > 0 && <SquadPrintPreview document={squadDocument()} onClose={() => setPrintPreview(false)} />}
        </div>
      </section>
      <section className="panel match-squad-panel internal-lineup">
        <div className="panel-heading"><div><p className="eyebrow">Só equipa técnica</p><h2>Onze inicial</h2></div>
          <span className="count-pill">{squad.filter(p => p.squad_role === "starter").length}/11 titulares</span></div>
        <p className="privacy-hint">Define aqui titulares, suplentes e capitão. Estas escolhas ficam fora da convocatória partilhada.</p>
        {!squad.length && <p className="muted">Convoca primeiro os atletas.</p>}
        <div className="squad-list">{registrations.filter(player => squad.some(entry => entry.registration_id === player.id)).map(player => {
          const entry = squad.find(item => item.registration_id === player.id)!;
          return <div className="squad-builder-row" key={player.id}>
            <span className="shirt-number">{player.shirt_number ?? "—"}</span>
            <span className="squad-player-name"><strong>{player.athlete?.full_name ?? "Atleta"}</strong><small>{entry.squad_role === "starter" ? "Titular" : entry.squad_role === "substitute" ? "Suplente" : "Por definir"} · {formatPlayedMinutes(minutesByPlayer[player.id] ?? 0).minutes}′</small></span>
            <div className="squad-role-buttons" role="group" aria-label={"Função de " + player.athlete?.full_name}>
              {([["starter","Titular"],["substitute","Suplente"],["called_up","Por definir"]] as const).map(([role,label]) =>
                <button type="button" key={role} aria-pressed={entry.squad_role === role}
                  disabled={busy || (role === "starter" && entry.squad_role !== "starter" && squad.filter(p => p.squad_role === "starter").length >= 11)}
                  onClick={() => void updateSquad(player.id, role)}>{label}</button>)}
            </div>
            {entry.squad_role === "starter" && <label className="captain-check"><input type="checkbox" checked={entry.is_captain} disabled={busy}
              onChange={event => void toggleCaptain(player.id, event.target.checked)} /> Capitão</label>}
          </div>;
        })}</div>
      </section>

      {localStatus === "finished" && (
        <AthleteReviews
          client={client}
          matchId={match.id}
          profileId={profile.id}
          registrations={registrations}
          squad={squad}
          setNotice={setNotice}
        />
      )}

      <section className="panel match-notes-panel">
        <div className="panel-heading"><div><p className="eyebrow">Pós-jogo</p><h2>Notas do treinador</h2></div></div>
        <form onSubmit={(event) => void saveNote(event)}>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4} maxLength={4000} placeholder="Observações sobre o jogo para consulta da equipa técnica…" />
          <p className="privacy-hint">Não introduzas informação médica, escolar ou psicológica nestas notas.</p>
          <button className="button button-primary" disabled={busy}>{savedNote ? "Guardado" : "Guardar notas"}</button>
        </form>
      </section>
    </div>
  );
}

function AthleteReviews({
  client,
  matchId,
  profileId,
  registrations,
  squad,
  setNotice,
}: {
  client: SupabaseClient<any>;
  matchId: string;
  profileId: string;
  registrations: Registration[];
  squad: SquadRecord[];
  setNotice: (message: string) => void;
}) {
  const [ratings, setRatings] = useState<Record<string, { technical: string; tactical: string }>>({});
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    let active = true;
    void client
      .from("athlete_match_reviews")
      .select("registration_id, technical_rating, tactical_rating")
      .eq("match_id", matchId)
      .eq("created_by", profileId)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setNotice("Não foi possível carregar as avaliações.");
          return;
        }
        setRatings(Object.fromEntries((data ?? []).map((row: { registration_id: string; technical_rating: number | null; tactical_rating: number | null }) => [
          row.registration_id,
          {
            technical: row.technical_rating === null ? "" : String(row.technical_rating),
            tactical: row.tactical_rating === null ? "" : String(row.tactical_rating),
          },
        ])));
      });
    return () => { active = false; };
  }, [client, matchId, profileId, setNotice]);

  async function saveReview(registrationId: string) {
    const rating = ratings[registrationId] ?? { technical: "", tactical: "" };
    setBusyId(registrationId);
    const { error } = await client.from("athlete_match_reviews").upsert(
      {
        match_id: matchId,
        registration_id: registrationId,
        created_by: profileId,
        technical_rating: rating.technical === "" ? null : Number(rating.technical),
        tactical_rating: rating.tactical === "" ? null : Number(rating.tactical),
      },
      { onConflict: "match_id,registration_id,created_by" },
    );
    setBusyId("");
    setNotice(error ? "Não foi possível guardar a avaliação." : "Avaliação guardada.");
  }

  const calledUp = registrations.filter((item) => squad.some((entry) => entry.registration_id === item.id));
  return (
    <section className="panel reviews-panel">
      <div className="panel-heading"><div><p className="eyebrow">Pós-jogo</p><h2>Avaliação dos atletas</h2></div></div>
      <p className="privacy-hint">Avaliações técnicas e táticas de 0 a 10. As dimensões física e psicológica ficam fora desta fase.</p>
      {calledUp.length === 0 ? <EmptyState title="Sem atletas convocados" detail="Prepara a convocatória para avaliar o desempenho individual." /> : (
        <div className="review-list">
          {calledUp.map((player) => {
            const rating = ratings[player.id] ?? { technical: "", tactical: "" };
            return (
              <div className="review-row" key={player.id}>
                <div className="review-player"><span className="shirt-number">{player.shirt_number ?? "—"}</span><strong>{player.athlete?.full_name ?? "Atleta"}</strong></div>
                <label>Técnica<input type="number" min="0" max="10" step="0.5" inputMode="decimal" value={rating.technical} onChange={(event) => setRatings((current) => ({ ...current, [player.id]: { ...rating, technical: event.target.value } }))} /></label>
                <label>Tática<input type="number" min="0" max="10" step="0.5" inputMode="decimal" value={rating.tactical} onChange={(event) => setRatings((current) => ({ ...current, [player.id]: { ...rating, tactical: event.target.value } }))} /></label>
                <button className="button button-secondary button-small" disabled={busyId === player.id} onClick={() => void saveReview(player.id)}>{busyId === player.id ? "…" : "Guardar"}</button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

type ClockState = { elapsedSeconds: number; startedAt: number | null };

function readClock(matchId: string): ClockState {
  const cached = readLocalCache<ClockState>("gd-match-clock-" + matchId);
  return { elapsedSeconds: Math.max(0, cached?.elapsedSeconds || 0), startedAt: cached?.startedAt || null };
}

function readPendingStatus(matchId: string): { status: MatchRecord["status"]; actualDurationSeconds: number | null } | null {
  const cached = readLocalCache<{ status?: MatchRecord["status"]; actualDurationSeconds?: number | null }>("gd-match-status-" + matchId);
  if (!cached?.status || !["scheduled", "live", "finished"].includes(cached.status)) return null;
  return { status: cached.status, actualDurationSeconds: cached.actualDurationSeconds ?? null };
}

function maxEventTime(events: MatchEventRecord[]) {
  return events.reduce((max, event) => Math.max(max, event.elapsed_seconds), 0);
}

function PageTitle({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-title-row"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="muted">{subtitle}</p></div>{action && <div className="page-title-action">{action}</div>}</div>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><div className="empty-mark">○</div><strong>{title}</strong><p>{detail}</p></div>;
}

function formatLongDate(date: Date) {
  return new Intl.DateTimeFormat("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Lisbon" }).format(date);
}

function formatShortDate(value: string) {
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short", timeZone: "Europe/Lisbon" }).format(new Date(value)).replace(".", "");
}

function dateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function safeFileName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "documento";
}

function athleteDocumentMime(file: File) {
  const allowed = new Set([
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "image/jpeg", "image/png", "image/webp",
  ]);
  if (allowed.has(file.type)) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    pdf: "application/pdf", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  };
  return extension ? byExtension[extension] ?? "" : "";
}

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeZone: "Europe/Lisbon" }).format(new Date(`${value.slice(0, 10)}T12:00:00`));
}

function isExpired(value?: string | null) { return Boolean(value && value < dateInputValue()); }

function federationStatusLabel(value?: Registration["federation_status"]) {
  return ({ pending: "Por confirmar", active: "Ativa", expired: "Expirada", suspended: "Suspensa" } as Record<string, string>)[value ?? "pending"];
}

function athleteDocumentTypeLabel(value: AthleteDocument["document_type"]) {
  return ({ registration: "Inscrição", medical: "Exame médico", identity: "Identificação", consent: "Autorização", insurance: "Seguro", other: "Outro" } as Record<string, string>)[value] ?? value;
}

function developmentFocusLabel(focus: AthleteDevelopmentRecord["focus"]) {
  const labels: Record<AthleteDevelopmentRecord["focus"], string> = {
    technical: "Técnica", tactical: "Tática", physical: "Física", attitude: "Atitude", goal: "Objetivo",
  };
  return labels[focus];
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" }).format(new Date(value));
}

function formatClock(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("pt-PT") ?? "").join("");
}

function playerName(registrations: Registration[], registrationId: string | null) {
  if (!registrationId) return "Sem atleta associado";
  return registrations.find((item) => item.id === registrationId)?.athlete?.full_name ?? "Atleta";
}

function eventLabel(type: OfflineMatchEvent["eventType"]) {
  const labels: Record<OfflineMatchEvent["eventType"], string> = {
    goal: "Golo",
    own_goal: "Autogolo",
    opponent_goal: "Golo do adversário",
    assist: "Assistência",
    yellow_card: "Cartão amarelo",
    red_card: "Cartão vermelho",
    substitution: "Substituição",
    note: "Nota",
  };
  return labels[type];
}

function eventIcon(type: OfflineMatchEvent["eventType"]) {
  const icons: Record<OfflineMatchEvent["eventType"], string> = {
    goal: "⚽",
    own_goal: "↘",
    opponent_goal: "⚽",
    assist: "+",
    yellow_card: "▰",
    red_card: "▰",
    substitution: "↔",
    note: "•",
  };
  return icons[type];
}


