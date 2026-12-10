import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Player = { id: string; shirt_number: number | null; athlete: { full_name: string } | null };
type Status = "available" | "unavailable" | "maybe";
type AvailabilityValue = { status: Status; note: string };
type RecordRow = { registration_id: string; status: Status; response_note: string | null };
const choices: { value: Status; label: string }[] = [
  { value: "available", label: "Confirmado" },
  { value: "unavailable", label: "Ausente" },
  { value: "maybe", label: "Em dúvida" },
];

export default function EventAvailabilityEditor({ client, eventType, eventId, registrations, profileId, setNotice, onChange }: {
  client: SupabaseClient<any>; eventType: "training" | "match"; eventId: string;
  registrations: Player[]; profileId: string; setNotice: (message: string) => void;
  onChange?: (registrationId: string, status: Status | null) => void;
}) {
  const [values, setValues] = useState<Record<string, AvailabilityValue>>({});
  const [busyId, setBusyId] = useState("");
  const [toast, setToast] = useState("");
  const eventColumn = eventType === "training" ? "training_session_id" : "match_id";

  useEffect(() => {
    let active = true;
    void client.from("event_availability").select("registration_id, status, response_note").eq(eventColumn, eventId).then(({ data, error }) => {
      if (!active) return;
      if (error) { setNotice("Não foi possível carregar as confirmações deste evento."); return; }
      setValues(Object.fromEntries(((data ?? []) as RecordRow[]).map((row) => [row.registration_id, { status: row.status, note: row.response_note ?? "" }])));
    });
    return () => { active = false; };
  }, [client, eventColumn, eventId, setNotice]);

  async function saveStatus(registrationId: string, value: Status | null) {
    setBusyId(registrationId);
    let result;
    if (!value) {
      result = await client.from("event_availability").delete().eq(eventColumn, eventId).eq("registration_id", registrationId);
    } else {
      const { data: existing, error: lookupError } = await client.from("event_availability").select("id").eq(eventColumn, eventId).eq("registration_id", registrationId).maybeSingle();
      if (lookupError) { setBusyId(""); setToast("Não foi possível verificar a confirmação atual."); return; }
      const responseNote = values[registrationId]?.note.trim() || null;
      result = existing
        ? await client.from("event_availability").update({ status: value, response_note: responseNote, response_source: "staff", recorded_by: profileId, updated_at: new Date().toISOString() }).eq("id", existing.id)
        : await client.from("event_availability").insert({ [eventColumn]: eventId, registration_id: registrationId, status: value, response_note: responseNote, response_source: "staff", recorded_by: profileId });
    }
    setBusyId("");
    if (result.error) { setToast("Não foi possível guardar a disponibilidade. Atualiza a página e tenta novamente."); return; }
    setValues((current) => {
      const next = { ...current };
      if (value) next[registrationId] = { status: value, note: current[registrationId]?.note ?? "" };
      else delete next[registrationId];
      return next;
    });
    onChange?.(registrationId, value);
    setToast(value ? "Disponibilidade atualizada." : "Resposta removida.");
  }

  async function saveNote(registrationId: string) {
    const current = values[registrationId];
    if (!current) { setToast("Escolhe primeiro um estado de disponibilidade."); return; }
    setBusyId(registrationId);
    const { error } = await client.from("event_availability").update({ response_note: current.note.trim() || null, response_source: "staff", recorded_by: profileId, updated_at: new Date().toISOString() }).eq(eventColumn, eventId).eq("registration_id", registrationId);
    setBusyId("");
    if (error) { setToast("Não foi possível guardar a justificação."); return; }
    setToast("Justificação guardada.");
  }

  const responded = Object.keys(values).length;
  return <section className="event-availability-panel">
    <div className="event-availability-heading"><div><strong>Disponibilidade</strong><small>{responded} de {registrations.length} atletas com resposta</small></div><span className="count-pill">{responded}/{registrations.length}</span></div>
    {registrations.length ? <div className="event-availability-list">{registrations.map((player) => {
      const value = values[player.id];
      return <div className="event-availability-player" key={player.id}>
        <div className="event-availability-player-heading"><strong>{player.shirt_number ? `#${player.shirt_number} · ` : ""}{player.athlete?.full_name ?? "Atleta"}</strong>{value && <button className="text-button" type="button" disabled={busyId === player.id} onClick={() => void saveStatus(player.id, null)}>Limpar</button>}</div>
        <div className="availability-actions" role="group" aria-label={`Disponibilidade de ${player.athlete?.full_name ?? "atleta"}`}>
          {choices.map((choice) => <button key={choice.value} type="button" className={value?.status === choice.value ? "availability-choice active" : "availability-choice"} aria-pressed={value?.status === choice.value} disabled={busyId === player.id} onClick={() => void saveStatus(player.id, choice.value)}>{choice.label}</button>)}
        </div>
        {value?.status === "unavailable" && <div className="availability-note-row"><label>Justificação (opcional)<textarea rows={2} maxLength={500} value={value.note} onChange={(event) => setValues((current) => ({ ...current, [player.id]: { ...current[player.id], note: event.target.value } }))} placeholder="Motivo da ausência" /></label><button className="button button-secondary button-small" type="button" disabled={busyId === player.id} onClick={() => void saveNote(player.id)}>Guardar</button></div>}
      </div>;
    })}</div> : <p className="training-empty-inline">Adiciona atletas ao plantel para registar disponibilidade.</p>}
    {toast && <div className="toast-banner" role="status">{toast}</div>}
  </section>;
}
