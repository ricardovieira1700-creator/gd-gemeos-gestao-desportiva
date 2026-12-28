import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { ChangeEvent, FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TacticalBoard, { TacticalBoardPreview } from "./TacticalBoard";
import ActionDialog from "./ActionDialog";
import { TrainingRsvpManager } from "./TrainingRsvp";
import { matchesTrainingFilters, trainingTimeRange } from "./domain/training-planning.js";
import TrainingCatalogPicker, { type CatalogRow } from "./TrainingCatalogPicker";
import { catalogToExercise, svgToPng } from "./domain/training-catalog.js";
import { pickTemplateFields, templatePlanFields, templateExerciseFields } from "./domain/training-templates.js";

type Profile = { id: string; club_id: string; full_name: string; role: "admin" | "coach" | "coordinator" | "secretary" | "fiscal" | "health_staff" | "wellbeing_staff" };
type TeamSeason = {
  id: string;
  team_id: string;
  season_id: string;
  teams: { name: string; category?: string } | null;
  seasons: { name: string; starts_on: string; ends_on: string } | null;
};
type Registration = {
  id: string;
  shirt_number: number | null;
  athlete: { full_name: string } | null;
};
type Macrocycle = { id: string; title: string; starts_on: string; ends_on: string };
type Period = {
  id: string; macrocycle_id: string; period_type: string; title: string;
  starts_on: string; ends_on: string; objectives_by_month: string;
};
type Microcycle = {
  id: string; macrocycle_id: string; period_id: string; week_number: number;
  title: string; starts_on: string; ends_on: string; opponent: string | null; focus: string | null;
};
type Exercise = {
  id?: string; title: string; duration_minutes: string; description: string;
  spatial_organization: string; variants: string; diagram_path: string;
  diagram_url: string; diagram_file?: File; phase?: "initial" | "fundamental" | "final";
  library_exercise_id?: string | null; category?: string; objective?: string; success_criteria?: string;
  repetitions?: string; athlete_count?: string; board_data?: string; save_to_library?: boolean;
  actual_duration_minutes?: number | null; actual_notes?: string;
};
type LibraryExercise = Omit<Exercise, "diagram_file" | "diagram_url" | "duration_minutes" | "athlete_count"> & {
  id: string; title: string; duration_minutes: number; athlete_count: number | null; created_at: string; tags?: string[]; diagram_url?: string;
};
type Session = {
  id: string; title: string; starts_at: string; ends_at: string | null; venue: string | null;
  meeting_point: string | null; arrival_at: string | null; equipment_note: string | null;
  microcycle_id: string | null; session_number: number | null; team_variant: string | null;
  duration_total_minutes: number | null; primary_coach: string | null; assistant_coach: string | null;
  expected_athletes: number | null; materials: string[]; technical_tactical_objective: string | null;
  physical_objective: string | null; psychosocial_objective: string | null;
  initial_duration_minutes: number | null; initial_description: string | null;
  initial_space: string | null; initial_rules: string | null; final_duration_minutes: number | null;
  final_description: string | null; athlete_feedback: string | null; post_training_notes: string | null;
  execution_notes?: string | null; execution_recorded_at?: string | null;
};
type TrainingTemplate = {
  id: string; title: string; created_by: string; created_at: string;
  plan: Partial<SessionDraft>; exercises: Array<Partial<Exercise> & { duration_minutes: number | string; board_data?: unknown }>;
};
type Attendance = { training_session_id: string; registration_id: string; status: string; note?: string | null; marked_by?: string | null };
type Venue = { id: string; name: string; surface: string | null; dimensions: string | null; active: boolean };
type SessionDraft = Omit<Session, "id" | "ends_at"> & { id?: string; ends_at?: string | null; exercises: Exercise[] };

const periodLabels: Record<string, string> = {
  preparatory: "Preparatório", competitive: "Competitivo", transitional: "Transitório",
};
const attendanceStates = [
  { value: "present", label: "Presente" },
  { value: "justified_absence", label: "Falta justificada" },
  { value: "unexcused_absence", label: "Falta injustificada" },
  { value: "disciplinary_absence", label: "Falta disciplinar" },
  { value: "injured", label: "Lesionado" },
  { value: "conditioned", label: "Condicionado" },
] as const;
const materialOptions = ["Cones", "Sinalizadores", "Coletes", "Bolas", "Balizas", "Estacas", "Escada de agilidade", "Mini-balizas"];

function emptyExercise(): Exercise {
  return { title: "", duration_minutes: "", description: "", spatial_organization: "", variants: "", diagram_path: "", diagram_url: "", phase: "fundamental", category: "Técnico-tático", objective: "", success_criteria: "", repetitions: "", athlete_count: "", board_data: JSON.stringify({ markers: [], strokes: [] }), save_to_library: true };
}
function localDateTime(value?: string) {
  const date = value ? new Date(value) : new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}
function displayDate(value: string) {
  return new Date(value + (value.length === 10 ? "T12:00:00" : "")).toLocaleDateString("pt-PT", { day: "2-digit", month: "short", year: "numeric" });
}
function displayTime(value: string) {
  return new Date(value).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
}
function errorText(error: unknown) {
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "Ocorreu um erro inesperado.";
}
function parseBoardData(value?: string) {
  try { const parsed = JSON.parse(value || "{}"); return parsed && typeof parsed === "object" ? parsed : { markers: [], strokes: [] }; }
  catch { return { markers: [], strokes: [] }; }
}
function draftFromSession(session?: Session, exercises: Exercise[] = [], coach = ""): SessionDraft {
  return {
    ...(session ?? { title: "Treino", starts_at: localDateTime(), venue: null, meeting_point: "", arrival_at: "", equipment_note: "", microcycle_id: null,
      session_number: null, team_variant: null, duration_total_minutes: 90, primary_coach: coach,
      assistant_coach: "", expected_athletes: null, materials: [], technical_tactical_objective: "",
      physical_objective: "", psychosocial_objective: "", initial_duration_minutes: 15,
      initial_description: "", initial_space: "", initial_rules: "", final_duration_minutes: 10,
      final_description: "", athlete_feedback: "", post_training_notes: "" }),
    id: session?.id,
    ends_at: session?.ends_at ?? null,
    starts_at: session ? localDateTime(session.starts_at) : localDateTime(),
    venue: session?.venue ?? "",
    meeting_point: session?.meeting_point ?? "",
    arrival_at: session?.arrival_at ? localDateTime(session.arrival_at) : "",
    equipment_note: session?.equipment_note ?? "",
    microcycle_id: session?.microcycle_id ?? "",
    primary_coach: session?.primary_coach ?? coach,
    assistant_coach: session?.assistant_coach ?? "",
    materials: session?.materials ?? [],
    technical_tactical_objective: session?.technical_tactical_objective ?? "",
    physical_objective: session?.physical_objective ?? "",
    psychosocial_objective: session?.psychosocial_objective ?? "",
    initial_description: session?.initial_description ?? "",
    initial_space: session?.initial_space ?? "",
    initial_rules: session?.initial_rules ?? "",
    final_description: session?.final_description ?? "",
    athlete_feedback: session?.athlete_feedback ?? "",
    post_training_notes: session?.post_training_notes ?? "",
    exercises,
  };
}

export default function TrainingPlanningView({
  client, profile, teamSeason, registrations, setNotice, onCreated, request, onRequestHandled,
}: {
  client: SupabaseClient<any>; profile: Profile; teamSeason: TeamSeason;
  registrations: Registration[]; setNotice: (message: string) => void; onCreated: () => void;
  request: { sessionId?: string; startsAt?: string; action?: "details" | "confirmations" } | null; onRequestHandled: () => void;
}) {
  const [section, setSection] = useState<"overview" | "plan" | "archive" | "templates">("overview");
  const [macros, setMacros] = useState<Macrocycle[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [microcycles, setMicrocycles] = useState<Microcycle[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [exercises, setExercises] = useState<Record<string, Exercise[]>>({});
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [libraryExercises, setLibraryExercises] = useState<LibraryExercise[]>([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [templates, setTemplates] = useState<TrainingTemplate[]>([]);
  const [templateError, setTemplateError] = useState("");
  const [templateBusy, setTemplateBusy] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [executionSession, setExecutionSession] = useState<Session | null>(null);
  const [requestedRsvp, setRequestedRsvp] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [moduleError, setModuleError] = useState("");
  const [selectedMacroId, setSelectedMacroId] = useState("");
  const [editor, setEditor] = useState<SessionDraft | null>(null);
  const [exerciseDraft, setExerciseDraft] = useState<Exercise | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [sessionCatalogOpen, setSessionCatalogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attendanceBusy, setAttendanceBusy] = useState("");
  const [search, setSearch] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [filterPeriod, setFilterPeriod] = useState("");
  const [filterMicro, setFilterMicro] = useState("");
  const [filterCoach, setFilterCoach] = useState("");
  const [selectedPrint, setSelectedPrint] = useState<string[]>([]);
  const [macroTitle, setMacroTitle] = useState(`Planeamento ${teamSeason.seasons?.name ?? "da época"}`);
  const [macroStart, setMacroStart] = useState(teamSeason.seasons?.starts_on ?? "");
  const [macroEnd, setMacroEnd] = useState(teamSeason.seasons?.ends_on ?? "");
  const [periodDraft, setPeriodDraft] = useState({ period_type: "preparatory", title: "", starts_on: "", ends_on: "", objectives_by_month: "" });
  const [microDraft, setMicroDraft] = useState({ period_id: "", week_number: "1", title: "", starts_on: "", ends_on: "", opponent: "", focus: "" });
  const [venueDraft, setVenueDraft] = useState({ name: "", surface: "", dimensions: "" });

  async function loadAll() {
    setLoading(true);
    setModuleError("");
    const [macroResult, periodResult, microResult, sessionResult, venueResult, libraryResult] = await Promise.all([
      client.from("training_macrocycles").select("*").eq("team_season_id", teamSeason.id).order("starts_on"),
      client.from("training_periods").select("*").eq("team_season_id", teamSeason.id).order("starts_on"),
      client.from("training_microcycles").select("*").eq("team_season_id", teamSeason.id).order("starts_on"),
      client.from("training_sessions").select("*").eq("team_season_id", teamSeason.id).order("starts_at", { ascending: false }),
      client.from("training_venues").select("*").eq("club_id", profile.club_id).eq("active", true).order("name"),
      client.from("training_exercise_library").select("*").eq("club_id", profile.club_id).order("title"),
    ]);
    const migrationError = macroResult.error || periodResult.error || microResult.error || sessionResult.error || venueResult.error || libraryResult.error;
    if (migrationError) {
      setModuleError("A estrutura deste módulo ainda não está ativa na base de dados. É necessário aplicar a atualização do planeamento de treinos no Supabase.");
      setLoading(false);
      return;
    }
    const nextMacros = (macroResult.data ?? []) as Macrocycle[];
    const nextPeriods = (periodResult.data ?? []) as Period[];
    const nextMicros = (microResult.data ?? []) as Microcycle[];
    const nextSessions = (sessionResult.data ?? []) as Session[];
    setMacros(nextMacros);
    setPeriods(nextPeriods);
    setMicrocycles(nextMicros);
    setSessions(nextSessions);
    setVenues((venueResult.data ?? []) as Venue[]);
    const libraryRows = (libraryResult.data ?? []) as LibraryExercise[];
    const signedLibrary = await Promise.all(libraryRows.map(async (row) => {
      if (!row.diagram_path) return { ...row, diagram_url: "" };
      const { data } = await client.storage.from("training-diagrams").createSignedUrl(row.diagram_path, 3600);
      return { ...row, diagram_url: data?.signedUrl ?? "" };
    }));
    setLibraryExercises(signedLibrary);
    setSelectedMacroId((current) => nextMacros.some((item) => item.id === current) ? current : nextMacros[0]?.id ?? "");
    if (nextSessions.length) {
      const [exerciseResult, attendanceResult] = await Promise.all([
        client.from("training_exercises").select("*").in("training_session_id", nextSessions.map((item) => item.id)).order("exercise_order"),
        client.from("attendance").select("training_session_id, registration_id, status, note, marked_by").in("training_session_id", nextSessions.map((item) => item.id)),
      ]);
      if (exerciseResult.error || attendanceResult.error) {
        setModuleError("Não foi possível carregar exercícios ou assiduidade. Confirma as permissões no Supabase.");
      } else {
        const exerciseRows = (exerciseResult.data ?? []) as (Exercise & { training_session_id: string; board_data: unknown })[];
        const signedRows = await Promise.all(exerciseRows.map(async (row) => {
          const normalised = { ...row, board_data: typeof row.board_data === "string" ? row.board_data : JSON.stringify(row.board_data ?? { markers: [], strokes: [] }) };
          if (!row.diagram_path) return { ...normalised, diagram_url: "" };
          const { data } = await client.storage.from("training-diagrams").createSignedUrl(row.diagram_path, 3600);
          return { ...normalised, diagram_url: data?.signedUrl ?? "" };
        }));
        setExercises(Object.fromEntries(nextSessions.map((item) => [item.id, signedRows.filter((row) => row.training_session_id === item.id)])));
        setAttendance((attendanceResult.data ?? []) as Attendance[]);
      }
    } else {
      setExercises({});
      setAttendance([]);
    }
    setLoading(false);
  }

  async function loadTemplates() {
    const { data, error } = await client.from("training_session_templates").select("*")
      .eq("club_id", profile.club_id).order("created_at", { ascending: false });
    if (error) {
      setTemplates([]);
      setTemplateError("Não foi possível carregar os modelos partilhados. Confirma a atualização da base de dados.");
      return;
    }
    setTemplateError("");
    setTemplates((data ?? []) as TrainingTemplate[]);
  }
  useEffect(() => { void loadAll(); }, [client, teamSeason.id, profile.club_id]);
  useEffect(() => { void loadTemplates(); }, [client, profile.club_id]);

  useEffect(() => {
    if (!request || loading) return;
    if (request.sessionId) {
      const session = sessions.find((item) => item.id === request.sessionId);
      if (session && request.action === "confirmations") { setSection("overview"); setRequestedRsvp(session.id); }
      else if (session) editSession(session);
    } else {
      startNewSession();
      if (request.startsAt) setEditor((current) => current ? { ...current, starts_at: localDateTime(request.startsAt) } : current);
    }
    onRequestHandled();
  }, [request, loading, sessions]);

  const activeMacro = macros.find((item) => item.id === selectedMacroId) ?? macros[0];
  const activePeriods = periods.filter((item) => item.macrocycle_id === activeMacro?.id);
  const activeMicros = microcycles.filter((item) => item.macrocycle_id === activeMacro?.id);
  const coaches = useMemo(() => Array.from(new Set(sessions.map((item) => item.primary_coach).filter(Boolean) as string[])).sort(), [sessions]);
  const filteredSessions = useMemo(() => sessions.filter((item) => {
    const itemExercises = exercises[item.id] ?? [];
    const searchable = [item.title, item.primary_coach, item.assistant_coach, item.technical_tactical_objective,
      item.physical_objective, item.psychosocial_objective, item.post_training_notes,
      ...itemExercises.map((exercise) => exercise.title + " " + exercise.description)].join(" ").toLocaleLowerCase("pt-PT");
    return matchesTrainingFilters(item, {
      searchable, search, month: filterMonth, periodId: filterPeriod,
      period: periods.find((entry) => entry.id === filterPeriod), microId: filterMicro, coach: filterCoach,
    });
  }), [sessions, exercises, search, filterMonth, filterPeriod, filterMicro, filterCoach, periods]);
  const presentCount = attendance.filter((item) => item.status === "present").length;

  function startNewSession() {
    closeExerciseComposer();
    setEditor(draftFromSession(undefined, [], profile.full_name));
    setSection("overview");
  }
  function editSession(session: Session) {
    closeExerciseComposer();
    setEditor(draftFromSession(session, exercises[session.id] ?? [], profile.full_name));
    setSection("overview");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function shareSession(session: Session) {
    if (templateBusy) return;
    setTemplateBusy(session.id);
    const copied: string[] = [];
    let submitted = false;
    try {
      const paths: Record<string, string> = {};
      for (const exercise of exercises[session.id] ?? []) {
        if (!exercise.diagram_path) continue;
        if (exercise.diagram_path.startsWith(`library/${profile.club_id}/`)) continue;
        if (!exercise.id) throw new Error("Exercício sem identificação.");
        const { data, error } = await client.storage.from("training-diagrams").download(exercise.diagram_path);
        if (error || !data) throw new Error("Não foi possível obter um diagrama.");
        const extension = exercise.diagram_path.split(".").pop()?.toLowerCase();
        const suffix = extension && ["png", "jpg", "jpeg", "webp"].includes(extension) ? extension : "png";
        const path = `library/${profile.club_id}/${crypto.randomUUID()}.${suffix}`;
        const upload = await client.storage.from("training-diagrams").upload(path, data, { contentType: data.type || "image/png", upsert: false });
        if (upload.error) throw new Error("Não foi possível copiar um diagrama.");
        copied.push(path);
        paths[exercise.id] = path;
      }
      // A lost response can still mean the database committed the template.
      // Keep copied diagrams once the RPC has been submitted.
      submitted = true;
      const { error } = await client.rpc("share_training_session_template", { p_session: session.id, p_diagrams: paths });
      if (error) throw new Error(errorText(error));
      await loadTemplates();
      setNotice("Modelo partilhado com os treinadores do clube.");
    } catch (error) {
      if (!submitted && copied.length) await client.storage.from("training-diagrams").remove(copied);
      setNotice(submitted ? "Não foi possível confirmar a partilha. Verifica os modelos antes de tentar novamente. " + errorText(error)
        : "Não foi possível partilhar o modelo: " + errorText(error));
    } finally { setTemplateBusy(""); }
  }

  async function useTemplate(template: TrainingTemplate) {
    if (templateBusy) return;
    setTemplateBusy(template.id);
    try {
      const rows = await Promise.all(template.exercises.map(async item => {
        const fields = pickTemplateFields(item as Record<string, unknown>, templateExerciseFields);
        let diagramUrl = "";
        if (item.diagram_path) {
          const { data, error } = await client.storage.from("training-diagrams").createSignedUrl(item.diagram_path, 3600);
          if (error || !data?.signedUrl) throw new Error("Não foi possível abrir um diagrama do modelo.");
          diagramUrl = data.signedUrl;
        }
        return { ...emptyExercise(), ...fields, duration_minutes: String(item.duration_minutes),
          diagram_url: diagramUrl,
          board_data: typeof item.board_data === "string" ? item.board_data : JSON.stringify(item.board_data ?? { markers: [], strokes: [] }),
          save_to_library: false } as Exercise;
      }));
      closeExerciseComposer();
      const draft = draftFromSession(undefined, [], profile.full_name);
      const plan = pickTemplateFields(template.plan as Record<string, unknown>, templatePlanFields);
      setEditor({ ...draft, ...plan, title: template.title, exercises: rows });
      setSection("overview");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setNotice("Não foi possível abrir o modelo: " + errorText(error));
    } finally { setTemplateBusy(""); }
  }

  async function deleteTemplate(template: TrainingTemplate) {
    if (templateBusy || !window.confirm("Remover este modelo partilhado? As fichas já criadas mantêm-se.")) return;
    setTemplateBusy(template.id);
    const { error } = await client.from("training_session_templates").delete().eq("id", template.id);
    setTemplateBusy("");
    if (error) { setNotice("Não foi possível remover o modelo: " + errorText(error)); return; }
    await loadTemplates();
    setNotice("Modelo removido.");
  }

  function duplicateSession(session: Session) {
    closeExerciseComposer();
    const copy = draftFromSession(session, exercises[session.id] ?? [], profile.full_name);
    const nextWeek = new Date(session.starts_at);
    nextWeek.setDate(nextWeek.getDate() + 7);
    copy.id = undefined;
    copy.ends_at = null;
    copy.title = session.title + " · cópia";
    copy.starts_at = localDateTime(nextWeek.toISOString());
    copy.session_number = null;
    copy.exercises = copy.exercises.map(({ id: _id, diagram_file: _file, ...exercise }) => ({ ...exercise, diagram_file: undefined }));
    setEditor(copy);
    setSection("overview");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeExerciseComposer() {
    if (exerciseDraft?.diagram_url.startsWith("blob:")) URL.revokeObjectURL(exerciseDraft.diagram_url);
    setExerciseDraft(null);
    setLibraryOpen(false);
    setCatalogOpen(false);
  }

  useEffect(() => {
    if (!exerciseDraft) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") closeExerciseComposer();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [exerciseDraft]);

  function addExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !exerciseDraft || editor.exercises.length >= 30) return;
    setEditor((current) => current ? { ...current, exercises: [...current.exercises, exerciseDraft] } : current);
    setExerciseDraft(null);
  }

  function chooseLibraryExercise(item: LibraryExercise) {
    setExerciseDraft({
      ...emptyExercise(), id: undefined, library_exercise_id: item.id,
      title: item.title, duration_minutes: String(item.duration_minutes), description: item.description,
      spatial_organization: item.spatial_organization ?? "", variants: item.variants ?? "",
      diagram_path: item.diagram_path ?? "", diagram_url: (item as LibraryExercise & { diagram_url?: string }).diagram_url ?? "",
      phase: item.phase ?? "fundamental", category: item.category ?? "Técnico-tático",
      objective: item.objective ?? "", success_criteria: item.success_criteria ?? "",
      repetitions: item.repetitions ?? "", athlete_count: item.athlete_count == null ? "" : String(item.athlete_count),
      board_data: typeof item.board_data === "string" ? item.board_data : JSON.stringify(item.board_data ?? { markers: [], strokes: [] }),
      save_to_library: false,
    });
    setLibrarySearch("");
    setLibraryOpen(false);
  }

  async function addCatalogExercises(rows: CatalogRow[]) {
    const prepared: Exercise[] = [];
    try {
      for (const row of rows) {
        const file = await svgToPng(row.svg);
        const exercise = catalogToExercise(row);
        prepared.push({ ...emptyExercise(), ...exercise,
          description: exercise.description + "\nMaterial: " + row.material + "\nJogadores: " + row.jogadores,
          diagram_file: file, diagram_url: URL.createObjectURL(file),
        });
      }
      setEditor(current => current ? { ...current, exercises: [...current.exercises, ...prepared].slice(0, 30) } : current);
      setSessionCatalogOpen(false);
    } catch (error) {
      prepared.forEach(item => URL.revokeObjectURL(item.diagram_url));
      throw error;
    }
  }

  async function chooseCatalogExercise(row: CatalogRow) {
    const file = await svgToPng(row.svg);
    const exercise = catalogToExercise(row);
    setExerciseDraft({ ...emptyExercise(), ...exercise,
      description: exercise.description + "\nMaterial: " + row.material + "\nJogadores: " + row.jogadores,
      diagram_file: file, diagram_url: URL.createObjectURL(file),
    });
    setCatalogOpen(false); setLibraryOpen(false);
  }

  async function saveSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const duration = Number(editor.duration_total_minutes || 0);
    const range = trainingTimeRange(editor.starts_at, duration);
    if (!range || (editor.arrival_at && Number.isNaN(new Date(editor.arrival_at).getTime()))) {
      setNotice("Verifica a data, a hora e a duração do treino (1 a 240 minutos).");
      return;
    }
    setSaving(true);
    setNotice("");
    const sessionPayload = {
      team_season_id: teamSeason.id,
      title: editor.title.trim() || `Treino${editor.session_number ? " n.º " + editor.session_number : ""}`,
      ...range,
      venue: editor.venue?.trim() || null,
      meeting_point: editor.meeting_point?.trim() || null,
      arrival_at: editor.arrival_at ? new Date(editor.arrival_at).toISOString() : null,
      equipment_note: editor.equipment_note?.trim() || null,
      microcycle_id: editor.microcycle_id || null,
      session_number: Number(editor.session_number) || null,
      team_variant: editor.team_variant || null,
      duration_total_minutes: duration || null,
      primary_coach: editor.primary_coach?.trim() || null,
      assistant_coach: editor.assistant_coach?.trim() || null,
      expected_athletes: Number(editor.expected_athletes) || null,
      materials: editor.materials,
      technical_tactical_objective: editor.technical_tactical_objective?.trim(),
      physical_objective: editor.physical_objective?.trim(),
      psychosocial_objective: editor.psychosocial_objective?.trim(),
      initial_duration_minutes: Number(editor.initial_duration_minutes) || 0,
      initial_description: editor.initial_description?.trim(),
      initial_space: editor.initial_space?.trim(),
      initial_rules: editor.initial_rules?.trim(),
      final_duration_minutes: Number(editor.final_duration_minutes) || 0,
      final_description: editor.final_description?.trim(),
      athlete_feedback: editor.athlete_feedback?.trim(),
      post_training_notes: editor.post_training_notes?.trim(),
      ...(editor.id ? {} : { created_by: profile.id }),
    };
    let sessionId = editor.id;
    if (sessionId) {
      const { error } = await client.from("training_sessions").update(sessionPayload).eq("id", sessionId);
      if (error) { setSaving(false); setNotice("Não foi possível guardar a ficha: " + errorText(error)); return; }
    } else {
      const { data, error } = await client.from("training_sessions").insert(sessionPayload).select("id").single();
      if (error || !data) { setSaving(false); setNotice("Não foi possível criar a ficha: " + errorText(error)); return; }
      sessionId = data.id as string;
      // Keep the new id if an upload or exercise save fails, so a retry edits
      // this session instead of creating another one.
      setEditor(current => current ? { ...current, id: sessionId } : current);
    }
    const preparedExercises: Record<string, unknown>[] = [];
    for (const [index, exercise] of editor.exercises.entries()) {
      let diagramPath = exercise.diagram_path || null;
      const createLibraryEntry = !!exercise.save_to_library && !exercise.library_exercise_id;
      if (exercise.diagram_file) {
        const safeName = exercise.diagram_file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g, "-").slice(-90);
        diagramPath = `${createLibraryEntry ? `library/${profile.club_id}` : teamSeason.id}/${crypto.randomUUID()}-${safeName}`;
        const { error } = await client.storage.from("training-diagrams").upload(diagramPath, exercise.diagram_file, { upsert: false, contentType: exercise.diagram_file.type });
        if (error) { setSaving(false); setNotice("A ficha foi criada, mas a imagem não foi carregada: " + errorText(error)); return; }
      }
      let libraryExerciseId = exercise.library_exercise_id ?? null;
      if (createLibraryEntry) {
        const { data: libraryRow, error: libraryError } = await client.from("training_exercise_library").insert({
          club_id: profile.club_id, title: exercise.title.trim(), category: exercise.category?.trim() || "Técnico-tático",
          objective: exercise.objective?.trim() || "", success_criteria: exercise.success_criteria?.trim() || "",
          duration_minutes: Number(exercise.duration_minutes), repetitions: exercise.repetitions?.trim() || "",
          athlete_count: Number(exercise.athlete_count) || null, description: exercise.description.trim(),
          spatial_organization: exercise.spatial_organization.trim() || null, variants: exercise.variants.trim() || null,
          board_data: parseBoardData(exercise.board_data), diagram_path: diagramPath, created_by: profile.id,
        }).select("id").single();
        if (libraryError || !libraryRow) { setSaving(false); setNotice("A ficha ficou guardada, mas não foi possível adicionar o exercício à biblioteca: " + errorText(libraryError)); return; }
        libraryExerciseId = libraryRow.id as string;
      }
      preparedExercises.push({
        training_session_id: sessionId, exercise_order: index + 1, title: exercise.title.trim(),
        duration_minutes: Number(exercise.duration_minutes), description: exercise.description.trim(),
        spatial_organization: exercise.spatial_organization.trim() || null,
        variants: exercise.variants.trim() || null, diagram_path: diagramPath,
        library_exercise_id: libraryExerciseId, phase: exercise.phase ?? "fundamental",
        category: exercise.category?.trim() || "Técnico-tático", objective: exercise.objective?.trim() || "",
        success_criteria: exercise.success_criteria?.trim() || "", repetitions: exercise.repetitions?.trim() || "",
        athlete_count: Number(exercise.athlete_count) || null, board_data: parseBoardData(exercise.board_data),
        actual_duration_minutes: exercise.actual_duration_minutes ?? null, actual_notes: exercise.actual_notes ?? null,
      });
    }
    const { error: exerciseError } = await client.rpc("replace_training_session_exercises", {
      target_training_session_id: sessionId, exercise_rows: preparedExercises,
    });
    setSaving(false);
    if (exerciseError) { setNotice("A sessão foi guardada, mas houve um erro nos exercícios: " + errorText(exerciseError)); return; }
    setEditor(null);
    setNotice("Ficha de treino guardada.");
    await loadAll();
    onCreated();
  }

  const refreshSessionAttendance = useCallback(async (sessionId: string) => {
    const { data, error } = await client.from("attendance")
      .select("training_session_id, registration_id, status, note, marked_by").eq("training_session_id", sessionId);
    if (!error && data) setAttendance(current => [
      ...current.filter(item => item.training_session_id !== sessionId), ...(data as Attendance[]),
    ]);
  }, [client]);

  async function setAttendanceStatus(sessionId: string, registrationId: string, status: string) {
    setAttendanceBusy(registrationId);
    try {
      const { data, error } = await client.from("attendance").upsert({
        training_session_id: sessionId, registration_id: registrationId, status, marked_by: profile.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: "training_session_id,registration_id" })
        .select("training_session_id, registration_id, status")
        .single();
      if (error) throw error;
      if (!data) throw new Error("O Supabase não confirmou a gravação. Tenta novamente.");
      setAttendance((current) => [
        ...current.filter((item) => !(item.training_session_id === sessionId && item.registration_id === registrationId)),
        data as Attendance,
      ]);
      setNotice("Assiduidade guardada.");
    } catch (error) {
      setNotice("Não foi possível guardar a assiduidade: " + errorText(error));
    } finally {
      setAttendanceBusy("");
    }
  }

  async function saveExecution(session: Session, exerciseRows: Exercise[], notes: string) {
    setSaving(true);
    for (const exercise of exerciseRows) {
      if (!exercise.id) continue;
      const { error } = await client.from("training_exercises").update({
        actual_duration_minutes: Number(exercise.actual_duration_minutes) || 0,
        actual_notes: exercise.actual_notes?.trim() || null,
      }).eq("id", exercise.id);
      if (error) { setSaving(false); setNotice("Não foi possível guardar a execução de todos os exercícios: " + errorText(error)); return; }
    }
    const { error } = await client.from("training_sessions").update({ execution_notes: notes.trim() || null, execution_recorded_at: new Date().toISOString() }).eq("id", session.id);
    setSaving(false);
    if (error) { setNotice("Os exercícios foram atualizados, mas não foi possível marcar a execução da sessão."); return; }
    setExecutionSession(null);
    setNotice("Execução real do treino guardada.");
    await loadAll();
    onCreated();
  }

  async function createMacro(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error } = await client.from("training_macrocycles").insert({ team_season_id: teamSeason.id, title: macroTitle.trim(), starts_on: macroStart, ends_on: macroEnd, created_by: profile.id });
    if (error) { setNotice("Não foi possível criar o macrociclo: " + errorText(error)); return; }
    setNotice("Macrociclo anual criado.");
    await loadAll();
  }
  async function createPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeMacro) return;
    const { error } = await client.from("training_periods").insert({ team_season_id: teamSeason.id, macrocycle_id: activeMacro.id, ...periodDraft });
    if (error) { setNotice("Não foi possível criar o período: " + errorText(error)); return; }
    setPeriodDraft({ period_type: "preparatory", title: "", starts_on: "", ends_on: "", objectives_by_month: "" });
    setNotice("Período de planeamento guardado.");
    await loadAll();
  }
  async function createMicro(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeMacro) return;
    const { error } = await client.from("training_microcycles").insert({ team_season_id: teamSeason.id, macrocycle_id: activeMacro.id, ...microDraft, week_number: Number(microDraft.week_number), opponent: microDraft.opponent.trim() || null, focus: microDraft.focus.trim() || null });
    if (error) { setNotice("Não foi possível criar o microciclo: " + errorText(error)); return; }
    setMicroDraft({ period_id: "", week_number: "1", title: "", starts_on: "", ends_on: "", opponent: "", focus: "" });
    setNotice("Microciclo guardado.");
    await loadAll();
  }
  async function createVenue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error } = await client.from("training_venues").insert({ club_id: profile.club_id, created_by: profile.id, ...venueDraft });
    if (error) { setNotice("Não foi possível guardar o campo: " + errorText(error)); return; }
    setVenueDraft({ name: "", surface: "", dimensions: "" });
    setNotice("Campo de treino adicionado.");
    await loadAll();
  }

  function togglePrint(id: string) {
    setSelectedPrint((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }
  function printSessions(ids: string[]) {
    setSelectedPrint(ids);
    window.setTimeout(() => window.print(), 80);
  }

  return (
    <div className="page-stack training-screen">
      <div className="page-title-row training-title-row">
        <div><p className="eyebrow">Planeamento · {teamSeason.teams?.name} · {teamSeason.seasons?.name}</p><h1>Treinos</h1><p className="muted">Do plano da época à ficha no campo, com exercícios e assiduidade no mesmo lugar.</p></div>
        <button className="button button-primary" onClick={startNewSession}>＋ Nova ficha</button>
      </div>

      <div className="training-tabs" role="tablist" aria-label="Secções do planeamento de treinos">
        {([ ["overview", "Sessões"], ["plan", "Plano da época"], ["templates", "Modelos partilhados"], ["archive", "Arquivo"] ] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={section === id} className={section === id ? "selected" : ""} onClick={() => { closeExerciseComposer(); setSection(id); if (id !== "overview") setEditor(null); }}>{label}</button>
        ))}
        <span className="training-tab-summary">{sessions.length} fichas guardadas</span>
      </div>

      {moduleError && <div className="training-module-error" role="alert"><strong>Planeamento por ativar</strong><span>{moduleError}</span></div>}
      {loading ? <div className="center-inline"><span className="loader" />A carregar planeamento…</div> : !moduleError && <>
        {section === "templates" && <section className="panel training-panel">
          <div className="panel-heading"><div><p className="eyebrow">Biblioteca do clube</p><h2>Modelos de sessão</h2><p className="muted">Reutiliza o planeamento de outros treinadores. A nova ficha fica independente do modelo.</p></div></div>
          <input type="search" value={templateSearch} onChange={event => setTemplateSearch(event.target.value)} placeholder="Pesquisar modelos" aria-label="Pesquisar modelos de sessão" />
          {templateError && <p role="alert">{templateError}</p>}
          <div className="training-session-list">{templates.filter(item => item.title.toLocaleLowerCase("pt-PT").includes(templateSearch.toLocaleLowerCase("pt-PT"))).map(item =>
            <article key={item.id} className="training-session-card"><div className="training-session-main"><h3>{item.title}</h3>
              <p>{item.plan.duration_total_minutes ?? "—"} min · {item.exercises.length} exercícios · {displayDate(item.created_at)}</p></div>
              <div className="training-session-actions"><button type="button" className="button button-primary button-small" disabled={!!templateBusy} onClick={() => void useTemplate(item)}>Criar ficha a partir do modelo</button>
                {(item.created_by === profile.id || profile.role === "admin") && <button type="button" className="text-button" disabled={!!templateBusy} onClick={() => void deleteTemplate(item)}>Remover modelo</button>}</div>
            </article>)}</div>
          {!templateError && templates.length === 0 && <p className="training-empty-inline">Ainda não há modelos. Partilha uma ficha guardada na secção Sessões.</p>}
        </section>}
        {section === "plan" && (
          <div className="training-layout">
            <section className="panel training-panel training-plan-panel">
              <div className="panel-heading"><div><p className="eyebrow">Macrociclo</p><h2>Plano da época</h2></div><span className="count-pill">{macros.length}</span></div>
              {macros.length > 0 && <label className="training-select-label">Macrociclo ativo<select value={selectedMacroId} onChange={(event) => setSelectedMacroId(event.target.value)}>{macros.map((item) => <option key={item.id} value={item.id}>{item.title} · {displayDate(item.starts_on)}–{displayDate(item.ends_on)}</option>)}</select></label>}
              <form className="training-form compact" onSubmit={(event) => void createMacro(event)}>
                <h3>{macros.length ? "Adicionar macrociclo" : "Criar planeamento anual"}</h3>
                <label>Nome do plano<input required value={macroTitle} onChange={(event) => setMacroTitle(event.target.value)} placeholder="Planeamento 2026/2027" /></label>
                <div className="training-form-grid"><label>Início<input required type="date" value={macroStart} onChange={(event) => setMacroStart(event.target.value)} /></label><label>Fim<input required type="date" value={macroEnd} onChange={(event) => setMacroEnd(event.target.value)} /></label></div>
                <button className="button button-primary button-small">Guardar macrociclo</button>
              </form>
              {activeMacro && <div className="training-period-list">{activePeriods.map((period) => <article className="training-period-card" key={period.id}>
                <span className="training-period-type">{periodLabels[period.period_type] ?? period.period_type}</span><strong>{period.title}</strong><small>{displayDate(period.starts_on)} — {displayDate(period.ends_on)}</small>
                {period.objectives_by_month && <p>{period.objectives_by_month}</p>}
                <span className="training-period-count">{microcycles.filter((micro) => micro.period_id === period.id).length} microciclos</span>
              </article>)}{activePeriods.length === 0 && <p className="training-empty-inline">Ainda não existem períodos neste macrociclo.</p>}</div>}
            </section>
            <div className="training-side-stack">
              {requestedRsvp && <TrainingRsvpManager client={client} sessionId={requestedRsvp} onClose={() => setRequestedRsvp(null)} />}
          <section className="panel training-panel">
                <div className="panel-heading"><div><p className="eyebrow">Faseamento</p><h2>Períodos de treino</h2></div></div>
                {activeMacro ? <form className="training-form" onSubmit={(event) => void createPeriod(event)}>
                  <label>Período<select value={periodDraft.period_type} onChange={(event) => setPeriodDraft({ ...periodDraft, period_type: event.target.value })}><option value="preparatory">Preparatório</option><option value="competitive">Competitivo</option><option value="transitional">Transitório</option></select></label>
                  <label>Designação<input required value={periodDraft.title} onChange={(event) => setPeriodDraft({ ...periodDraft, title: event.target.value })} placeholder="Pré-época / 1.ª volta" /></label>
                  <div className="training-form-grid"><label>Início<input type="date" required value={periodDraft.starts_on} onChange={(event) => setPeriodDraft({ ...periodDraft, starts_on: event.target.value })} /></label><label>Fim<input type="date" required value={periodDraft.ends_on} onChange={(event) => setPeriodDraft({ ...periodDraft, ends_on: event.target.value })} /></label></div>
                  <label>Objetivos por mês / trimestre<textarea value={periodDraft.objectives_by_month} onChange={(event) => setPeriodDraft({ ...periodDraft, objectives_by_month: event.target.value })} placeholder="Setembro: adaptação e princípios de jogo…" /></label>
                  <button className="button button-secondary button-small">Adicionar período</button>
                </form> : <p className="training-empty-inline">Cria primeiro um macrociclo para definir os períodos.</p>}
              </section>
              <section className="panel training-panel">
                <div className="panel-heading"><div><p className="eyebrow">Semana tipo</p><h2>Novo microciclo</h2></div></div>
                {activeMacro && activePeriods.length ? <form className="training-form" onSubmit={(event) => void createMicro(event)}>
                  <label>Período associado<select required value={microDraft.period_id} onChange={(event) => setMicroDraft({ ...microDraft, period_id: event.target.value })}><option value="">Escolher período</option>{activePeriods.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
                  <div className="training-form-grid"><label>N.º da semana<input type="number" min="1" max="60" required value={microDraft.week_number} onChange={(event) => setMicroDraft({ ...microDraft, week_number: event.target.value })} /></label><label>Nome<input required value={microDraft.title} onChange={(event) => setMicroDraft({ ...microDraft, title: event.target.value })} placeholder="Semana 12" /></label></div>
                  <div className="training-form-grid"><label>De<input type="date" required value={microDraft.starts_on} onChange={(event) => setMicroDraft({ ...microDraft, starts_on: event.target.value })} /></label><label>Até<input type="date" required value={microDraft.ends_on} onChange={(event) => setMicroDraft({ ...microDraft, ends_on: event.target.value })} /></label></div>
                  <label>Jogo / adversário<input value={microDraft.opponent} onChange={(event) => setMicroDraft({ ...microDraft, opponent: event.target.value })} /></label>
                  <label>Foco semanal<input value={microDraft.focus} onChange={(event) => setMicroDraft({ ...microDraft, focus: event.target.value })} placeholder="Pressão após perda" /></label>
                  <button className="button button-secondary button-small">Guardar microciclo</button>
                </form> : <p className="training-empty-inline">Cria um período antes de adicionar microciclos.</p>}
              </section>
              {profile.role === "admin" && <section className="panel training-panel">
                <div className="panel-heading"><div><p className="eyebrow">Instalações</p><h2>Campos e relvados</h2></div></div>
                <form className="training-form" onSubmit={(event) => void createVenue(event)}><label>Nome do campo<input required value={venueDraft.name} onChange={(event) => setVenueDraft({ ...venueDraft, name: event.target.value })} placeholder="Campo principal" /></label><div className="training-form-grid"><label>Piso<input value={venueDraft.surface} onChange={(event) => setVenueDraft({ ...venueDraft, surface: event.target.value })} placeholder="Relva sintética" /></label><label>Dimensões<input value={venueDraft.dimensions} onChange={(event) => setVenueDraft({ ...venueDraft, dimensions: event.target.value })} placeholder="100 × 64 m" /></label></div><button className="button button-secondary button-small">Adicionar campo</button></form>
                {venues.length > 0 && <ul className="training-venue-list">{venues.map((item) => <li key={item.id}><strong>{item.name}</strong><small>{[item.surface, item.dimensions].filter(Boolean).join(" · ")}</small></li>)}</ul>}
              </section>}
            </div>
            {activeMacro && activeMicros.length > 0 && <section className="panel training-panel training-micro-list-panel"><div className="panel-heading"><div><p className="eyebrow">Preparação semanal</p><h2>Microciclos</h2></div><span className="count-pill">{activeMicros.length}</span></div><div className="training-micro-list">{activeMicros.map((item) => <article key={item.id}><span>MICRO {String(item.week_number).padStart(2, "0")}</span><div><strong>{item.title}</strong><small>{displayDate(item.starts_on)} — {displayDate(item.ends_on)}{item.opponent ? ` · Jogo vs. ${item.opponent}` : ""}</small></div><p>{item.focus || "Sem foco semanal indicado"}</p><button className="text-button" onClick={() => { closeExerciseComposer(); setEditor({ ...draftFromSession(undefined, [], profile.full_name), microcycle_id: item.id, title: `Treino · ${item.title}` }); setSection("overview"); }}>＋ Criar sessão</button></article>)}</div></section>}
          </div>
        )}

        {section === "overview" && <>
          {editor && <ActionDialog label="Ficha de treino" onClose={() => { closeExerciseComposer(); setEditor(null); }}><form className="panel training-session-form" onSubmit={(event) => void saveSession(event)}>
            <div className="panel-heading"><div><p className="eyebrow">{editor.id ? "Editar ficha" : "Nova unidade de treino"}</p><h2>{editor.title || "Ficha de treino"}</h2></div><button type="button" className="text-button" onClick={() => { closeExerciseComposer(); setEditor(null); }}>Fechar</button></div>
            <div className="training-form-section"><h3>Identificação da sessão</h3><div className="training-session-grid">
              <label>Título da ficha<input required value={editor.title} onChange={(event) => setEditor({ ...editor, title: event.target.value })} placeholder="Treino de circulação" /></label>
              <label>Data e hora<input required type="datetime-local" value={editor.starts_at} onChange={(event) => setEditor({ ...editor, starts_at: event.target.value })} /></label>
              <label>Duração total (min)<input required type="number" min="1" max="240" value={editor.duration_total_minutes ?? ""} onChange={(event) => setEditor({ ...editor, duration_total_minutes: Number(event.target.value) })} /></label>
              <label>N.º da sessão<input required type="number" min="1" max="500" value={editor.session_number ?? ""} onChange={(event) => setEditor({ ...editor, session_number: Number(event.target.value) || null })} placeholder="24" /></label>
              <label>Equipa<select value={editor.team_variant ?? ""} onChange={(event) => setEditor({ ...editor, team_variant: event.target.value || null })}><option value="">Equipa principal</option><option value="A">Equipa A</option><option value="B">Equipa B</option><option value="C">Equipa C</option></select></label>
              <label>Microciclo<select value={editor.microcycle_id ?? ""} onChange={(event) => setEditor({ ...editor, microcycle_id: event.target.value || null })}><option value="">Sem microciclo</option>{microcycles.map((item) => <option key={item.id} value={item.id}>{item.title} · {displayDate(item.starts_on)}</option>)}</select></label>
              <label>Treinador principal<input required value={editor.primary_coach ?? ""} onChange={(event) => setEditor({ ...editor, primary_coach: event.target.value })} /></label>
              <label>Treinador adjunto (opcional)<input value={editor.assistant_coach ?? ""} onChange={(event) => setEditor({ ...editor, assistant_coach: event.target.value })} /></label>
              <label>Atletas previstos<input required type="number" min="0" max="100" value={editor.expected_athletes ?? ""} onChange={(event) => setEditor({ ...editor, expected_athletes: Number(event.target.value) || null })} /></label>
              <label>Campo / local<input required list="training-venues" value={editor.venue ?? ""} onChange={(event) => setEditor({ ...editor, venue: event.target.value })} placeholder="Escolher ou escrever" /><datalist id="training-venues">{venues.map((item) => <option key={item.id} value={item.name} />)}</datalist></label>
              <label>Hora de concentração<input type="datetime-local" value={editor.arrival_at ?? ""} onChange={(event) => setEditor({ ...editor, arrival_at: event.target.value })} /></label>
              <label>Ponto de encontro<input value={editor.meeting_point ?? ""} onChange={(event) => setEditor({ ...editor, meeting_point: event.target.value })} maxLength={160} placeholder="Ex.: entrada do campo" /></label>
              <label className="training-wide">Equipamento a usar / indicação para os atletas<input value={editor.equipment_note ?? ""} onChange={(event) => setEditor({ ...editor, equipment_note: event.target.value })} maxLength={300} placeholder="Ex.: equipamento preto, caneleiras" /></label>
              <label className="training-wide">Material necessário<select multiple value={editor.materials} onChange={(event) => setEditor({ ...editor, materials: Array.from(event.target.selectedOptions).map((option) => option.value) })}>{materialOptions.map((item) => <option key={item}>{item}</option>)}</select><small>Usa Ctrl/Cmd para selecionar vários materiais.</small></label>
            </div></div>
            <div className="training-form-section"><h3>Objetivos da sessão</h3><div className="training-session-grid">
              <label>Objetivo técnico-tático<input required value={editor.technical_tactical_objective ?? ""} onChange={(event) => setEditor({ ...editor, technical_tactical_objective: event.target.value })} placeholder="Circulação e variação do corredor" /></label>
              <label>Objetivo físico<input required value={editor.physical_objective ?? ""} onChange={(event) => setEditor({ ...editor, physical_objective: event.target.value })} placeholder="Velocidade de reação" /></label>
              <label className="training-wide">Objetivo psicossocial<input required value={editor.psychosocial_objective ?? ""} onChange={(event) => setEditor({ ...editor, psychosocial_objective: event.target.value })} placeholder="Comunicação, liderança e entreajuda" /></label>
            </div></div>
            <div className="training-form-section"><h3>Parte inicial · aquecimento</h3><div className="training-session-grid">
              <label>Duração (min)<input required type="number" min="0" max="120" value={editor.initial_duration_minutes ?? ""} onChange={(event) => setEditor({ ...editor, initial_duration_minutes: Number(event.target.value) })} /></label>
              <label>Dimensões do espaço<input required value={editor.initial_space ?? ""} onChange={(event) => setEditor({ ...editor, initial_space: event.target.value })} placeholder="20 × 20 m" /></label>
              <label className="training-wide">Descrição<textarea required value={editor.initial_description ?? ""} onChange={(event) => setEditor({ ...editor, initial_description: event.target.value })} /></label>
              <label className="training-wide">Regras / organização<textarea required value={editor.initial_rules ?? ""} onChange={(event) => setEditor({ ...editor, initial_rules: event.target.value })} /></label>
            </div></div>
            <div className="training-form-section"><div className="training-exercise-heading"><div><h3>Exercícios por fase</h3><p className="muted">Organiza aquecimento, parte fundamental e retorno à calma. Os exercícios podem ser reutilizados por todas as equipas do clube.</p></div><div className="training-session-actions">
                <button type="button" className="button button-secondary button-small" disabled={editor.exercises.length >= 30} onClick={() => setSessionCatalogOpen(true)}>Adicionar do catálogo</button>
                <button type="button" className="button button-primary button-small" disabled={editor.exercises.length >= 30} onClick={() => { setLibraryOpen(false); setExerciseDraft(emptyExercise()); }}>＋ Criar exercício</button>
              </div></div>
              {editor.exercises.length === 0 && <p className="training-empty-inline">Ainda não adicionaste exercícios. Cria um exercício ou escolhe um da biblioteca do clube.</p>}
              {editor.exercises.map((exercise, index) => <ExerciseEditor key={index} exercise={exercise} index={index} onChange={(next) => setEditor({ ...editor, exercises: editor.exercises.map((item, current) => current === index ? next : item) })} onRemove={() => setEditor({ ...editor, exercises: editor.exercises.filter((_, current) => current !== index) })} canRemove={editor.exercises.length > 1} />)}
            </div>
            <div className="training-form-section"><h3>Parte final · retorno à calma</h3><div className="training-session-grid">
              <label>Duração (min)<input required type="number" min="0" max="120" value={editor.final_duration_minutes ?? ""} onChange={(event) => setEditor({ ...editor, final_duration_minutes: Number(event.target.value) })} /></label>
              <label className="training-wide">Descrição<textarea required value={editor.final_description ?? ""} onChange={(event) => setEditor({ ...editor, final_description: event.target.value })} placeholder="Alongamentos, jogo lúdico, conversa final…" /></label>
              <label className="training-wide">Feedback dos atletas (após o treino)<textarea value={editor.athlete_feedback ?? ""} onChange={(event) => setEditor({ ...editor, athlete_feedback: event.target.value })} /></label>
            </div></div>
            <div className="training-form-section"><h3>Observações pós-treino</h3><label className="training-field-full">Cumprimento dos objetivos e incidências<textarea value={editor.post_training_notes ?? ""} onChange={(event) => setEditor({ ...editor, post_training_notes: event.target.value })} placeholder="Regista aspetos coletivos do treino; evita incluir dados clínicos detalhados neste campo." /></label><p className="privacy-hint">Para informação clínica individual, usa a área de saúde com acesso restrito.</p></div>
            <div className="training-save-row"><span>{editor.exercises.reduce((total, item) => total + (Number(item.duration_minutes) || 0), 0) + (Number(editor.initial_duration_minutes) || 0) + (Number(editor.final_duration_minutes) || 0)} min distribuídos pelas fases</span><button type="submit" className="button button-primary" disabled={saving || editor.exercises.length === 0}>{saving ? "A guardar…" : "Guardar ficha"}</button></div>
          </form></ActionDialog>}

          {editor && sessionCatalogOpen && <ActionDialog label="Adicionar exercícios do catálogo" onClose={() => setSessionCatalogOpen(false)}>
            <TrainingCatalogPicker scope={profile.club_id + ":" + profile.id} initialAge={teamSeason.teams?.category ?? teamSeason.teams?.name}
              maxSelected={30 - editor.exercises.length} onSelectMany={addCatalogExercises} />
          </ActionDialog>}
          {editor && exerciseDraft && <ActionDialog label="Criar exercício" onClose={closeExerciseComposer}>
            <section className="training-exercise-modal">
              <div className="training-exercise-modal-heading"><div><p className="eyebrow">Planeamento · Exercício {editor.exercises.length + 1} de 30</p><h2 id="training-exercise-modal-title">Criar exercício</h2><p>Define a dinâmica, organiza o espaço e desenha o esquema tático.</p></div><button type="button" className="exercise-close-button" aria-label="Fechar criação do exercício" onClick={closeExerciseComposer}>×</button></div>
              <div className="exercise-source-toolbar"><div><span className="exercise-source-mark">▤</span><span><strong>Começar de um exercício existente?</strong><small>{libraryExercises.length} exercícios na biblioteca do clube</small></span></div><button type="button" className="button button-secondary button-small" aria-expanded={libraryOpen} onClick={() => setLibraryOpen((open) => !open)}>{libraryOpen ? "Fechar biblioteca" : "Escolher da biblioteca"}</button></div>
              <button type="button" className="button button-secondary" aria-expanded={catalogOpen} onClick={() => setCatalogOpen(v => !v)}>{catalogOpen ? "Fechar catálogo" : "Explorar 1.000 exercícios"}</button>
              {catalogOpen && <TrainingCatalogPicker scope={profile.club_id+":"+profile.id} initialAge={teamSeason.teams?.category ?? teamSeason.teams?.name} onSelect={chooseCatalogExercise} />}
              {libraryOpen && <section className="exercise-library-picker">
                <div className="exercise-library-picker-heading"><div><strong>Biblioteca do clube</strong><small>Usa um exercício como base e adapta esta ficha.</small></div><input type="search" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} placeholder="Pesquisar por nome ou objetivo" aria-label="Pesquisar biblioteca de exercícios" /></div>
                <div className="exercise-library-picker-list">{libraryExercises.filter((item) => `${item.title} ${item.category} ${item.objective} ${item.tags?.join(" ") ?? ""}`.toLocaleLowerCase("pt-PT").includes(librarySearch.toLocaleLowerCase("pt-PT"))).slice(0, 8).map((item) => <article key={item.id}><div><strong>{item.title}</strong><small>{item.category} · {item.duration_minutes} min{item.objective ? ` · ${item.objective}` : ""}</small></div><button type="button" className="button button-secondary button-small" onClick={() => chooseLibraryExercise(item)}>Usar exercício</button></article>)}{libraryExercises.length === 0 && <p className="training-empty-inline">Ainda não há exercícios partilhados. Podes criar um novo e guardá-lo na biblioteca.</p>}{libraryExercises.length > 0 && libraryExercises.filter((item) => `${item.title} ${item.category} ${item.objective} ${item.tags?.join(" ") ?? ""}`.toLocaleLowerCase("pt-PT").includes(librarySearch.toLocaleLowerCase("pt-PT"))).length === 0 && <p className="training-empty-inline">Não encontrei exercícios com essa pesquisa.</p>}</div>
              </section>}
              <form className="training-exercise-modal-form" onSubmit={addExercise}>
                <ExerciseEditor exercise={exerciseDraft} index={editor.exercises.length} onChange={setExerciseDraft} onRemove={closeExerciseComposer} canRemove={false} />
                <div className="training-exercise-modal-actions"><button type="button" className="button button-secondary" onClick={closeExerciseComposer}>Cancelar</button><button type="submit" className="button button-primary">Adicionar à ficha</button></div>
              </form>
            </section>
          </ActionDialog>}

          <section className="panel training-panel">
            <div className="panel-heading"><div><p className="eyebrow">Época {teamSeason.seasons?.name}</p><h2>Fichas de treino</h2></div><div className="training-quick-stats"><span><strong>{sessions.length}</strong> sessões</span><span><strong>{presentCount}</strong> presenças registadas</span></div></div>
            {sessions.length === 0 ? <div className="training-empty"><strong>Começa pelo primeiro treino</strong><p>Cria uma ficha detalhada ou começa por estruturar o plano anual e os microciclos.</p><div><button className="button button-primary" onClick={startNewSession}>＋ Criar ficha</button><button className="button button-secondary" onClick={() => setSection("plan")}>Preparar plano anual</button></div></div> : <>
              <div className="training-filter-row"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar tema, exercício ou treinador" /><input type="month" value={filterMonth} onChange={(event) => setFilterMonth(event.target.value)} aria-label="Filtrar por mês" /><select value={filterPeriod} onChange={(event) => setFilterPeriod(event.target.value)}><option value="">Todos os períodos</option>{periods.map((item) => <option key={item.id} value={item.id}>{periodLabels[item.period_type]} · {item.title}</option>)}</select><select value={filterMicro} onChange={(event) => setFilterMicro(event.target.value)}><option value="">Todos os microciclos</option>{microcycles.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><select value={filterCoach} onChange={(event) => setFilterCoach(event.target.value)}><option value="">Todos os treinadores</option>{coaches.map((item) => <option key={item}>{item}</option>)}</select></div>
              <div className="training-bulk-row"><label><input type="checkbox" checked={filteredSessions.length > 0 && filteredSessions.every((item) => selectedPrint.includes(item.id))} onChange={(event) => setSelectedPrint(event.target.checked ? Array.from(new Set([...selectedPrint, ...filteredSessions.map((item) => item.id)])) : selectedPrint.filter((id) => !filteredSessions.some((item) => item.id === id)))} /> Selecionar sessões visíveis</label><button className="button button-secondary button-small" disabled={selectedPrint.length === 0} onClick={() => printSessions(selectedPrint)}>Exportar selecionadas ({selectedPrint.length})</button></div>
              <div className="training-session-list">{filteredSessions.map((session) => <SessionCard key={session.id} client={client} session={session} exercises={exercises[session.id] ?? []} microcycle={microcycles.find((item) => item.id === session.microcycle_id)} attendance={attendance.filter((item) => item.training_session_id === session.id)} registrations={registrations} onEdit={() => editSession(session)} onDuplicate={() => duplicateSession(session)} onShare={() => void shareSession(session)} sharing={templateBusy === session.id} onPrint={() => printSessions([session.id])} onExecution={() => setExecutionSession(session)} onRefreshAttendance={refreshSessionAttendance} onAttendance={setAttendanceStatus} busyRegistration={attendanceBusy} canManage={profile.role === "admin" || profile.role === "coach" || profile.role === "coordinator"} />)}</div>
              {filteredSessions.length === 0 && <p className="training-empty-inline">Não há fichas que correspondam a estes filtros.</p>}
            </>}
          </section>
        </>}

        {section === "archive" && <section className="panel training-panel">
          <div className="panel-heading"><div><p className="eyebrow">Consulta e auditoria</p><h2>Arquivo de treinos</h2><p className="muted">Filtra por mês, microciclo, treinador ou conteúdo da ficha.</p></div><button className="button button-secondary" disabled={!filteredSessions.length} onClick={() => printSessions(filteredSessions.map((item) => item.id))}>Exportar este resultado ({filteredSessions.length})</button></div>
          <div className="training-filter-row"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar objetivo ou tema" /><input type="month" value={filterMonth} onChange={(event) => setFilterMonth(event.target.value)} aria-label="Filtrar por mês" /><select value={filterPeriod} onChange={(event) => setFilterPeriod(event.target.value)}><option value="">Todos os períodos</option>{periods.map((item) => <option key={item.id} value={item.id}>{periodLabels[item.period_type]} · {item.title}</option>)}</select><select value={filterMicro} onChange={(event) => setFilterMicro(event.target.value)}><option value="">Todos os microciclos</option>{microcycles.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><select value={filterCoach} onChange={(event) => setFilterCoach(event.target.value)}><option value="">Todos os treinadores</option>{coaches.map((item) => <option key={item}>{item}</option>)}</select></div>
          <div className="training-archive-list">{filteredSessions.map((session) => <article key={session.id} className="training-archive-row"><input type="checkbox" checked={selectedPrint.includes(session.id)} onChange={() => togglePrint(session.id)} aria-label={`Selecionar ${session.title} para exportação`} /><div className="training-archive-date"><strong>{new Date(session.starts_at).toLocaleDateString("pt-PT", { day: "2-digit" })}</strong><small>{new Date(session.starts_at).toLocaleDateString("pt-PT", { month: "short", year: "numeric" })}</small></div><div className="training-archive-copy"><strong>{session.title}</strong><small>{session.primary_coach || "Treinador por indicar"} · {session.technical_tactical_objective || "Sem tema indicado"}</small></div><button className="button button-secondary button-small" onClick={() => editSession(session)}>Abrir ficha</button><button className="text-button" onClick={() => duplicateSession(session)}>Duplicar</button></article>)}</div>
          {selectedPrint.length > 0 && <div className="training-archive-export"><span>{selectedPrint.length} fichas selecionadas</span><button className="button button-primary" onClick={() => printSessions(selectedPrint)}>Exportar PDF</button></div>}
          {!filteredSessions.length && <div className="training-empty-inline">O arquivo ainda não tem sessões para estes filtros.</div>}
        </section>}
      </>}

      {selectedPrint.length > 0 && createPortal(<div className="training-print-root" aria-hidden="true">{sessions.filter((item) => selectedPrint.includes(item.id)).map((session) => <PrintSheet key={session.id} session={session} teamSeason={teamSeason} exercises={exercises[session.id] ?? []} microcycle={microcycles.find((item) => item.id === session.microcycle_id)} attendance={attendance.filter((item) => item.training_session_id === session.id)} registrations={registrations} />)}</div>, document.body)}
      {executionSession && <ExecutionDialog session={executionSession} exercises={exercises[executionSession.id] ?? []} saving={saving} onClose={() => setExecutionSession(null)} onSave={(rows, notes) => void saveExecution(executionSession, rows, notes)} />}
    </div>
  );
}

function ExerciseEditor({ exercise, index, onChange, onRemove, canRemove }: {
  exercise: Exercise; index: number; onChange: (exercise: Exercise) => void; onRemove: () => void; canRemove: boolean;
}) {
  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!(["image/jpeg", "image/png", "image/webp"].includes(file.type)) || file.size > 5 * 1024 * 1024) {
      window.alert("Escolhe uma imagem JPG, PNG ou WEBP até 5 MB.");
      event.target.value = "";
      return;
    }
    onChange({ ...exercise, diagram_file: file, diagram_url: URL.createObjectURL(file) });
  }
  return <article className="training-exercise-card exercise-editor-card">
    {canRemove && <div className="training-exercise-card-head"><strong>Exercício {index + 1}</strong><button type="button" className="text-button danger-text" onClick={onRemove}>Remover exercício</button></div>}
    {exercise.library_exercise_id && <div className="exercise-source-note">Exercício da biblioteca selecionado. As alterações ficam nesta ficha e não alteram o original.</div>}
    <div className="exercise-editor-body">
      <section className="exercise-editor-section">
        <div className="exercise-section-heading"><span>01</span><div><h3>Identificação</h3><p>O essencial para encontrares e planeares este exercício.</p></div></div>
        <div className="training-session-grid">
          <label className="training-wide">Nome do exercício<input required value={exercise.title} onChange={(event) => onChange({ ...exercise, title: event.target.value })} placeholder="Ex.: Rondo 5 × 2" /></label>
          <label>Categoria<input value={exercise.category ?? ""} onChange={(event) => onChange({ ...exercise, category: event.target.value })} placeholder="Posse, finalização, transição…" /></label>
          <label>Fase do treino<select value={exercise.phase ?? "fundamental"} onChange={(event) => onChange({ ...exercise, phase: event.target.value as Exercise["phase"] })}><option value="initial">Parte inicial · ativação</option><option value="fundamental">Parte fundamental</option><option value="final">Parte final · retorno à calma</option></select></label>
          <label>Duração prevista<input required type="number" min="1" max="180" value={exercise.duration_minutes} onChange={(event) => onChange({ ...exercise, duration_minutes: event.target.value })} placeholder="Minutos" /></label>
          <label className="training-wide">Objetivo específico<input value={exercise.objective ?? ""} onChange={(event) => onChange({ ...exercise, objective: event.target.value })} placeholder="O que se pretende treinar?" /></label>
        </div>
      </section>

      <section className="exercise-editor-section">
        <div className="exercise-section-heading"><span>02</span><div><h3>Como executar</h3><p>Explica a dinâmica para que qualquer treinador a consiga orientar.</p></div></div>
        <div className="training-session-grid">
          <label className="training-wide">Descrição da dinâmica<textarea required rows={4} value={exercise.description} onChange={(event) => onChange({ ...exercise, description: event.target.value })} placeholder="Descreve a organização, as regras e o que os jogadores devem fazer." /></label>
          <label>Organização do espaço<input value={exercise.spatial_organization} onChange={(event) => onChange({ ...exercise, spatial_organization: event.target.value })} placeholder="Ex.: 20 × 20 m · 4 mini-balizas" /></label>
          <label>Repetições / séries<input value={exercise.repetitions ?? ""} onChange={(event) => onChange({ ...exercise, repetitions: event.target.value })} placeholder="Ex.: 4 × 3 min" /></label>
          <label>Número de atletas<input type="number" min="1" max="100" value={exercise.athlete_count ?? ""} onChange={(event) => onChange({ ...exercise, athlete_count: event.target.value })} placeholder="Ex.: 16" /></label>
          <label>Variantes<textarea rows={2} value={exercise.variants} onChange={(event) => onChange({ ...exercise, variants: event.target.value })} placeholder="Progressão ou regressão do exercício" /></label>
        </div>
      </section>

      <section className="exercise-editor-section exercise-board-section">
        <div className="exercise-section-heading"><span>03</span><div><h3>Esquema tático</h3><p>Desenha a disposição dos jogadores e os movimentos principais.</p></div></div>
        <TacticalBoard value={exercise.board_data ?? ""} onChange={(board_data) => onChange({ ...exercise, board_data })} />
      </section>

      <details className="exercise-extra-details">
        <summary>Critérios, imagem e biblioteca <span>Opcional</span></summary>
        <div className="exercise-extra-grid">
          <label className="training-wide">Critérios de sucesso<textarea rows={3} value={exercise.success_criteria ?? ""} onChange={(event) => onChange({ ...exercise, success_criteria: event.target.value })} placeholder="O que observar para considerar o objetivo atingido?" /></label>
          <label className="training-wide">Imagem de referência<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseFile} /><small>JPG, PNG ou WEBP · máximo 5 MB</small></label>
          {exercise.diagram_url && <div className="training-diagram-preview"><img src={exercise.diagram_url} alt={`Esquema do exercício ${index + 1}`} /><button type="button" className="text-button" onClick={() => onChange({ ...exercise, diagram_url: "", diagram_path: "", diagram_file: undefined })}>Remover imagem</button></div>}
          {exercise.library_exercise_id ? <p className="privacy-hint training-wide">Este exercício foi reutilizado da biblioteca. As alterações desta ficha não alteram a versão original partilhada.</p> : <label className="checkbox-field training-wide"><input type="checkbox" checked={exercise.save_to_library ?? false} onChange={(event) => onChange({ ...exercise, save_to_library: event.target.checked })} />Guardar uma cópia na biblioteca do clube para reutilizar noutras equipas</label>}
        </div>
      </details>
    </div>
  </article>;
}

function SessionCard({ client, session, exercises, microcycle, attendance, registrations, onEdit, onDuplicate, onPrint, onExecution, onRefreshAttendance, onAttendance, busyRegistration, canManage, onShare, sharing }: {
  client: SupabaseClient<any>;
  session: Session; exercises: Exercise[]; microcycle?: Microcycle; attendance: Attendance[]; registrations: Registration[];
  onEdit: () => void; onDuplicate: () => void; onPrint: () => void; onExecution: () => void; onShare: () => void; sharing: boolean;
  onRefreshAttendance: (sessionId: string) => Promise<void>;
  onAttendance: (sessionId: string, registrationId: string, status: string) => void;
  busyRegistration: string; canManage: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [rsvpOpen, setRsvpOpen] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    void onRefreshAttendance(session.id);
    const interval = window.setInterval(() => void onRefreshAttendance(session.id), 15000);
    return () => window.clearInterval(interval);
  }, [expanded, session.id, onRefreshAttendance]);
  const attendanceMap = Object.fromEntries(attendance.map((item) => [item.registration_id, item.status]));
  const communicated = Object.fromEntries(attendance.filter(item => item.marked_by === null).map(item => [item.registration_id, item]));
  const present = attendance.filter((item) => item.status === "present").length;
  const marked = attendance.filter((item) => item.status !== "pending").length;
  const plannedExerciseMinutes = exercises.reduce((sum, item) => sum + (Number(item.duration_minutes) || 0), 0);
  const actualExerciseMinutes = exercises.reduce((sum, item) => sum + (Number(item.actual_duration_minutes) || 0), 0);
  return <article className="training-session-card">
    <div className="training-session-card-top"><div className="training-session-date"><strong>{new Date(session.starts_at).toLocaleDateString("pt-PT", { day: "2-digit" })}</strong><small>{new Date(session.starts_at).toLocaleDateString("pt-PT", { month: "short" })}</small></div><div className="training-session-main"><div className="training-session-kicker">{session.session_number ? `Sessão n.º ${session.session_number} · ` : ""}{displayTime(session.starts_at)} · {session.duration_total_minutes ?? "—"} min</div><h3>{session.title}</h3><p>{session.primary_coach || "Treinador por indicar"}{session.assistant_coach ? ` · Adjunto ${session.assistant_coach}` : ""}{session.venue ? ` · ${session.venue}` : ""}</p><div className="training-tags">{microcycle && <span>{microcycle.title}</span>}{session.team_variant && <span>Equipa {session.team_variant}</span>}<span>{exercises.length} {exercises.length === 1 ? "exercício" : "exercícios"}</span><span>{present}/{registrations.length} presentes</span>{session.execution_recorded_at && <span>Execução registada · {actualExerciseMinutes}/{plannedExerciseMinutes} min</span>}</div></div><div className="training-session-actions"><button className="button button-secondary button-small" onClick={() => { if (!expanded) void onRefreshAttendance(session.id); setExpanded(!expanded); }}>{expanded ? "Fechar assiduidade" : "Registar presenças"}</button>{canManage && <button className="button button-secondary button-small" onClick={() => setRsvpOpen(true)}>Partilhar presenças</button>}{canManage && <button className="button button-secondary button-small" onClick={onExecution}>Registar execução</button>}{canManage && <button className="button button-secondary button-small" onClick={onEdit}>Editar</button>}{canManage && <button className="button button-secondary button-small" disabled={sharing || !exercises.length} onClick={onShare}>{sharing ? "A partilhar…" : "Partilhar modelo"}</button>}<button className="button button-secondary button-small" onClick={onDuplicate}>Duplicar</button><button className="button button-secondary button-small" onClick={onPrint}>PDF</button></div></div>
    <div className="training-objective-strip"><span><small>Técnico-tático</small><strong>{session.technical_tactical_objective || "Por definir"}</strong></span><span><small>Físico</small><strong>{session.physical_objective || "Por definir"}</strong></span><span><small>Psicossocial</small><strong>{session.psychosocial_objective || "Por definir"}</strong></span></div>
    {rsvpOpen && <TrainingRsvpManager client={client} sessionId={session.id} onClose={() => { setRsvpOpen(false); void onRefreshAttendance(session.id); }} />}
    {expanded && <ActionDialog label="Registar presenças" onClose={() => setExpanded(false)}><div className="training-attendance-panel"><div className="training-attendance-heading"><div><strong>Assiduidade</strong><small>{marked} de {registrations.length} estados marcados · {present} presenças</small></div><span>{registrations.length ? Math.round((present / registrations.length) * 100) : 0}%</span></div>{registrations.length ? <div className="training-attendance-grid">{registrations.map((player) => <label key={player.id}><span>{player.shirt_number ? `#${player.shirt_number} · ` : ""}{player.athlete?.full_name ?? "Atleta"}{communicated[player.id] && <small className="training-rsvp-note">{communicated[player.id].status === "present" ? "Presença confirmada por mensagem" : communicated[player.id].note || "Resposta por mensagem"}</small>}</span><select value={attendanceMap[player.id] ?? "pending"} disabled={busyRegistration === player.id} onChange={(event) => onAttendance(session.id, player.id, event.target.value)}><option value="pending">Por marcar</option>{attendanceStates.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>)}</div> : <p className="training-empty-inline">Adiciona atletas ao plantel para registar a assiduidade.</p>}</div></ActionDialog>}
  </article>;
}

function ExecutionDialog({ session, exercises, saving, onClose, onSave }: {
  session: Session; exercises: Exercise[]; saving: boolean; onClose: () => void;
  onSave: (exercises: Exercise[], notes: string) => void;
}) {
  const [rows, setRows] = useState(exercises.map((item) => ({ ...item, actual_duration_minutes: item.actual_duration_minutes ?? Number(item.duration_minutes), actual_notes: item.actual_notes ?? "" })));
  const [notes, setNotes] = useState(session.execution_notes ?? "");
  const planned = rows.reduce((total, item) => total + Number(item.duration_minutes || 0), 0);
  const actual = rows.reduce((total, item) => total + Number(item.actual_duration_minutes || 0), 0);
  return <div className="training-exercise-modal-backdrop"><section className="training-exercise-modal execution-modal" role="dialog" aria-modal="true" aria-labelledby="execution-dialog-title">
    <div className="training-exercise-modal-heading"><div><p className="eyebrow">Depois do treino</p><h2 id="execution-dialog-title">Registar execução real</h2><p>{session.title} · previsto {planned} min · executado {actual} min</p></div><button type="button" className="text-button" onClick={onClose}>Fechar</button></div>
    <form className="training-exercise-modal-form" onSubmit={(event) => { event.preventDefault(); onSave(rows, notes); }}>
      {rows.map((exercise, index) => <article className="execution-row" key={exercise.id ?? index}><div><strong>{exercise.title}</strong><small>Planeado: {exercise.duration_minutes} min · {exercise.phase === "initial" ? "Parte inicial" : exercise.phase === "final" ? "Parte final" : "Parte fundamental"}</small></div><label>Duração real (min)<input type="number" min="0" max="240" value={exercise.actual_duration_minutes ?? 0} onChange={(event) => setRows((current) => current.map((item, currentIndex) => currentIndex === index ? { ...item, actual_duration_minutes: Number(event.target.value) } : item))} /></label><label>Notas<textarea value={exercise.actual_notes ?? ""} onChange={(event) => setRows((current) => current.map((item, currentIndex) => currentIndex === index ? { ...item, actual_notes: event.target.value } : item))} placeholder="Ajustes feitos, resposta do grupo…" /></label></article>)}
      <label>Observações gerais da execução<textarea rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Diferenças face ao plano, objetivos atingidos e notas para o próximo treino" /></label>
      <div className="training-exercise-modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button><button className="button button-primary" disabled={saving}>{saving ? "A guardar…" : "Guardar execução"}</button></div>
    </form>
  </section></div>;
}

function PrintSheet({ session, teamSeason, exercises, microcycle, attendance, registrations }: {
  session: Session; teamSeason: TeamSeason; exercises: Exercise[]; microcycle?: Microcycle;
  attendance: Attendance[]; registrations: Registration[];
}) {
  const attendanceMap = Object.fromEntries(attendance.map((item) => [item.registration_id, item.status]));
  const statusLabel = (status?: string) => attendanceStates.find((item) => item.value === status)?.label ?? "Por marcar";
  const initialExercises = exercises.filter((exercise) => exercise.phase === "initial");
  const fundamentalExercises = exercises.filter((exercise) => !exercise.phase || exercise.phase === "fundamental");
  const finalExercises = exercises.filter((exercise) => exercise.phase === "final");
  return <article className="training-print-sheet">
    <header className="training-print-header"><img src="/gd-gemeos-logo.png" alt="Grupo Desportivo de Gémeos" /><div><p>Grupo Desportivo de Gémeos</p><h1>Ficha da Unidade de Treino</h1><span>{teamSeason.teams?.name} · {teamSeason.seasons?.name}</span></div><div className="training-print-date">{displayDate(session.starts_at)}<br />{displayTime(session.starts_at)}</div></header>
    <div className="training-print-session-title"><h2>{session.title}</h2><span>{session.session_number ? `Sessão n.º ${session.session_number}` : "Sessão"}{session.team_variant ? ` · Equipa ${session.team_variant}` : ""}</span></div>
    <section className="training-print-grid"><div><small>Duração</small><strong>{session.duration_total_minutes ?? "—"} min</strong></div><div><small>Microciclo</small><strong>{microcycle?.title ?? "—"}</strong></div><div><small>Campo</small><strong>{session.venue || "—"}</strong></div><div><small>Treinador principal</small><strong>{session.primary_coach || "—"}</strong></div><div><small>Treinador adjunto</small><strong>{session.assistant_coach || "—"}</strong></div><div><small>Atletas previstos</small><strong>{session.expected_athletes ?? "—"}</strong></div></section>
    <section className="training-print-objectives"><h3>Objetivos da sessão</h3><p><strong>Técnico-tático</strong>{session.technical_tactical_objective || "—"}</p><p><strong>Físico</strong>{session.physical_objective || "—"}</p><p><strong>Psicossocial</strong>{session.psychosocial_objective || "—"}</p></section>
    <section className="training-print-phase"><h3>1 · Parte inicial · {session.initial_duration_minutes ?? 0} min</h3><p>{session.initial_description || "—"}</p><div><span>Espaço: {session.initial_space || "—"}</span><span>Regras: {session.initial_rules || "—"}</span></div>{initialExercises.map((exercise, index) => <PrintExercise key={exercise.id ?? index} exercise={exercise} index={index} />)}</section>
    <section className="training-print-phase"><h3>2 · Parte fundamental</h3>{fundamentalExercises.map((exercise, index) => <PrintExercise key={exercise.id ?? index} exercise={exercise} index={index} />)}</section>
    <section className="training-print-phase"><h3>3 · Parte final · {session.final_duration_minutes ?? 0} min</h3>{finalExercises.map((exercise, index) => <PrintExercise key={exercise.id ?? index} exercise={exercise} index={index} />)}<p>{session.final_description || "—"}</p><p><strong>Feedback dos atletas:</strong> {session.athlete_feedback || "—"}</p></section>
    {session.materials?.length > 0 && <p className="training-print-materials"><strong>Material:</strong> {session.materials.join(", ")}</p>}
    <section className="training-print-attendance"><h3>Assiduidade · {attendance.filter((item) => item.status === "present").length}/{registrations.length} presentes</h3><div>{registrations.map((player) => <span key={player.id}>{player.shirt_number ? `#${player.shirt_number} ` : ""}{player.athlete?.full_name}: {statusLabel(attendanceMap[player.id])}</span>)}</div></section>
    {session.post_training_notes && <section className="training-print-notes"><h3>Observações pós-treino</h3><p>{session.post_training_notes}</p></section>}
    {session.execution_recorded_at && <section className="training-print-notes"><h3>Execução real</h3><p>Planeamento dos exercícios: {exercises.reduce((total, exercise) => total + Number(exercise.duration_minutes || 0), 0)} min · realizado: {exercises.reduce((total, exercise) => total + Number(exercise.actual_duration_minutes || 0), 0)} min</p>{session.execution_notes && <p>{session.execution_notes}</p>}</section>}
    <footer className="training-print-signatures"><span>Treinador<br /><i>Assinatura</i></span><span>Coordenador técnico<br /><i>Assinatura</i></span></footer>
  </article>;
}

function PrintExercise({ exercise, index }: { exercise: Exercise; index: number }) {
  return <article className="training-print-exercise"><div><strong>{index + 1}. {exercise.title}</strong><span>{exercise.actual_duration_minutes != null ? `${exercise.duration_minutes} min planeados · ${exercise.actual_duration_minutes} min reais` : `${exercise.duration_minutes} min`}</span></div><p>{exercise.description}</p><small>Objetivo: {exercise.objective || "—"}</small><small>Critérios de sucesso: {exercise.success_criteria || "—"}</small><small>Organização: {exercise.spatial_organization || "—"}</small><small>Variantes: {exercise.variants || "—"}</small>{exercise.actual_notes && <small>Execução real: {exercise.actual_notes}</small>}<TacticalBoardPreview value={exercise.board_data} />{exercise.diagram_url && <img src={exercise.diagram_url} alt={`Esquema ${exercise.title}`} />}</article>;
}
