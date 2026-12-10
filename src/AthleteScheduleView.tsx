import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RSVPStatus } from "./domain/sports-management";

type AthleteEvent = {
  registration_id: string;
  team_season_id: string;
  event_kind: "training" | "match";
  event_id: string;
  title: string;
  opponent: string | null;
  is_home: boolean | null;
  starts_at: string;
  ends_at: string | null;
  venue: string | null;
  meeting_point: string | null;
  arrival_at: string | null;
  equipment: string | null;
  event_status: "scheduled" | "live" | "finished";
  team_name: string;
  season_name: string;
};
type AvailabilityRow = {
  training_session_id: string | null;
  match_id: string | null;
  status: RSVPStatus;
  response_note: string | null;
};
type RSVPValue = { status: RSVPStatus; note: string };

const rsvpChoices: { value: RSVPStatus; label: string }[] = [
  { value: "available", label: "Confirmado" },
  { value: "unavailable", label: "Ausente" },
  { value: "maybe", label: "Em dúvida" },
];

function eventKey(event: Pick<AthleteEvent, "event_kind" | "event_id">) {
  return `${event.event_kind}:${event.event_id}`;
}

function displayDate(value: string) {
  return new Date(value).toLocaleDateString("pt-PT", { weekday: "long", day: "2-digit", month: "long" });
}

function displayTime(value: string | null) {
  return value ? new Date(value).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) : "";
}

export default function AthleteScheduleView({ client, profileId, fullName }: {
  client: SupabaseClient<any>; profileId: string; fullName: string;
}) {
  const [events, setEvents] = useState<AthleteEvent[]>([]);
  const [responses, setResponses] = useState<Record<string, RSVPValue>>({});
  const [busyKey, setBusyKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let active = true;
    async function loadSchedule() {
      setLoading(true);
      setError("");
      const { data, error: scheduleError } = await client.from("athlete_schedule").select("*").order("starts_at", { ascending: true });
      if (!active) return;
      if (scheduleError) {
        setError("Não foi possível carregar a agenda. Atualiza a página ou contacta a direção.");
        setEvents([]);
        setLoading(false);
        return;
      }
      const nextEvents = (data ?? []) as AthleteEvent[];
      setEvents(nextEvents);
      const registrationIds = Array.from(new Set(nextEvents.map((event) => event.registration_id)));
      if (registrationIds.length) {
        const { data: responseRows } = await client.from("event_availability")
          .select("training_session_id, match_id, status, response_note")
          .in("registration_id", registrationIds);
        if (!active) return;
        const eventIds = new Set(nextEvents.map((event) => eventKey(event)));
        const nextResponses: Record<string, RSVPValue> = {};
        for (const row of (responseRows ?? []) as AvailabilityRow[]) {
          const key = row.match_id ? `match:${row.match_id}` : row.training_session_id ? `training:${row.training_session_id}` : "";
          if (key && eventIds.has(key)) nextResponses[key] = { status: row.status, note: row.response_note ?? "" };
        }
        setResponses(nextResponses);
      }
      setLoading(false);
    }
    void loadSchedule();
    return () => { active = false; };
  }, [client]);

  const upcoming = useMemo(() => events.filter((event) => new Date(event.starts_at).getTime() >= Date.now() - 60 * 60 * 1000), [events]);

  async function saveResponse(event: AthleteEvent, status: RSVPStatus) {
    const key = eventKey(event);
    const column = event.event_kind === "training" ? "training_session_id" : "match_id";
    const currentNote = responses[key]?.note.trim() || null;
    setBusyKey(key);
    const { data: existing, error: lookupError } = await client.from("event_availability")
      .select("id").eq(column, event.event_id).eq("registration_id", event.registration_id).maybeSingle();
    if (lookupError) {
      setBusyKey("");
      setNotice("Não foi possível verificar a tua resposta. Tenta novamente.");
      return;
    }
    const result = existing
      ? await client.from("event_availability").update({ status, response_note: currentNote, response_source: "athlete", recorded_by: profileId, updated_at: new Date().toISOString() }).eq("id", existing.id)
      : await client.from("event_availability").insert({ [column]: event.event_id, registration_id: event.registration_id, status, response_note: currentNote, response_source: "athlete", recorded_by: profileId });
    setBusyKey("");
    if (result.error) {
      setNotice("Não foi possível guardar a resposta. Confirma a ligação e tenta novamente.");
      return;
    }
    setResponses((current) => ({ ...current, [key]: { status, note: current[key]?.note ?? "" } }));
    setNotice("Presença atualizada.");
  }

  async function saveReason(event: AthleteEvent) {
    const key = eventKey(event);
    const response = responses[key];
    if (!response) { setNotice("Escolhe primeiro o teu estado de presença."); return; }
    const column = event.event_kind === "training" ? "training_session_id" : "match_id";
    setBusyKey(key);
    const { error: saveError } = await client.from("event_availability").update({ response_note: response.note.trim() || null, response_source: "athlete", recorded_by: profileId, updated_at: new Date().toISOString() })
      .eq(column, event.event_id).eq("registration_id", event.registration_id);
    setBusyKey("");
    setNotice(saveError ? "Não foi possível guardar a justificação." : "Justificação guardada.");
  }

  return <div className="athlete-shell">
    <header className="athlete-header">
      <div className="athlete-brand"><span className="brand-mark brand-mark-small"><img className="brand-logo-image" src="/gd-gemeos-logo.png" alt="" /></span><span><strong>GD Gémeos</strong><small>Agenda do atleta</small></span></div>
      <div className="athlete-user"><span>{fullName}</span><button className="button button-secondary button-small" onClick={() => void client.auth.signOut()}>Terminar sessão</button></div>
    </header>
    <main className="athlete-content">
      {notice && <div className="toast-banner" role="status">{notice}</div>}
      <div className="page-title-row athlete-title"><div><p className="eyebrow">A tua equipa</p><h1>Agenda e presenças</h1><p className="muted">Consulta os próximos treinos e jogos e confirma a tua presença.</p></div></div>
      {loading ? <div className="center-inline"><span className="loader" />A carregar a agenda…</div> : error ? <div className="panel athlete-empty"><p>{error}</p></div> : upcoming.length === 0 ? <div className="panel athlete-empty"><strong>Sem eventos próximos</strong><p>A direção ainda não marcou treinos ou jogos para a tua equipa.</p></div> : (
        <div className="athlete-event-list">{upcoming.map((event) => {
          const key = eventKey(event);
          const response = responses[key];
          const isPast = new Date(event.starts_at).getTime() < Date.now();
          const matchTitle = event.event_kind === "match" && event.opponent
            ? event.is_home ? `${event.team_name} vs. ${event.opponent}` : `${event.opponent} vs. ${event.team_name}`
            : event.title;
          return <article className="panel athlete-event-card" key={key}>
            <div className="athlete-event-top"><div><span className="athlete-event-kind">{event.event_kind === "training" ? "Treino" : "Jogo"} · {event.team_name} · {event.season_name}</span><h2>{matchTitle}</h2></div><span className={`status-badge status-${event.event_status}`}>{event.event_status === "live" ? "Ao vivo" : event.event_status === "finished" ? "Terminado" : "Agendado"}</span></div>
            <div className="athlete-event-details"><span>📅 {displayDate(event.starts_at)} · {displayTime(event.starts_at)}{event.ends_at ? `–${displayTime(event.ends_at)}` : ""}</span>{event.venue && <span>📍 {event.venue}</span>}{event.arrival_at && <span>🕒 Concentração: {displayTime(event.arrival_at)}</span>}{event.meeting_point && <span>Encontro: {event.meeting_point}</span>}{event.equipment && <span>🎒 {event.event_kind === "training" ? "Material" : "Equipamento"}: {event.equipment}</span>}</div>
            <div className="athlete-rsvp"><strong>A tua presença</strong><div className="availability-actions" role="group" aria-label={`Presença em ${matchTitle}`}>
              {rsvpChoices.map((choice) => <button key={choice.value} type="button" className={response?.status === choice.value ? "availability-choice active" : "availability-choice"} aria-pressed={response?.status === choice.value} disabled={isPast || busyKey === key} onClick={() => void saveResponse(event, choice.value)}>{choice.label}</button>)}
            </div>{response?.status === "unavailable" && <div className="availability-note-row athlete-reason"><label>Justificação (opcional)<textarea rows={2} maxLength={500} value={response.note} onChange={(change) => setResponses((current) => ({ ...current, [key]: { ...current[key], note: change.target.value } }))} placeholder="Indica o motivo da ausência" /></label><button className="button button-secondary button-small" disabled={busyKey === key} onClick={() => void saveReason(event)}>Guardar</button></div>}</div>
          </article>;
        })}</div>
      )}
    </main>
  </div>;
}
