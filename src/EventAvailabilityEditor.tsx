import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Player = { id: string; shirt_number: number | null; athlete: { full_name: string } | null };
type Status = "available" | "unavailable" | "maybe";
type RecordRow = { registration_id: string; status: Status };

export default function EventAvailabilityEditor({ client, eventType, eventId, registrations, profileId, setNotice }: {
  client: SupabaseClient<any>; eventType: "training" | "match"; eventId: string;
  registrations: Player[]; profileId: string; setNotice: (message: string) => void;
}) {
  const [values, setValues] = useState<Record<string, Status>>({});
  const [busyId, setBusyId] = useState("");
  const eventColumn = eventType === "training" ? "training_session_id" : "match_id";

  useEffect(() => {
    let active = true;
    void client.from("event_availability").select("registration_id, status").eq(eventColumn, eventId).then(({ data, error }) => {
      if (!active) return;
      if (error) { setNotice("Não foi possível carregar as confirmações deste evento."); return; }
      setValues(Object.fromEntries(((data ?? []) as RecordRow[]).map((row) => [row.registration_id, row.status])));
    });
    return () => { active = false; };
  }, [client, eventColumn, eventId, setNotice]);

  async function save(registrationId: string, value: string) {
    setBusyId(registrationId);
    let result;
    if (!value) result = await client.from("event_availability").delete().eq(eventColumn, eventId).eq("registration_id", registrationId);
    else {
      const { data: existing, error: lookupError } = await client.from("event_availability").select("id").eq(eventColumn, eventId).eq("registration_id", registrationId).maybeSingle();
      if (lookupError) { setBusyId(""); setNotice("Não foi possível verificar a confirmação atual."); return; }
      result = existing
        ? await client.from("event_availability").update({ status: value, recorded_by: profileId, updated_at: new Date().toISOString() }).eq("id", existing.id)
        : await client.from("event_availability").insert({ [eventColumn]: eventId, registration_id: registrationId, status: value, recorded_by: profileId });
    }
    setBusyId("");
    if (result.error) { setNotice("Não foi possível guardar a disponibilidade. Atualiza a página e tenta novamente."); return; }
    setValues((current) => { const next = { ...current }; if (value) next[registrationId] = value as Status; else delete next[registrationId]; return next; });
  }

  const responded = Object.keys(values).length;
  return <section className="event-availability-panel">
    <div className="event-availability-heading"><div><strong>Disponibilidade</strong><small>{responded} de {registrations.length} atletas com resposta · registada pela equipa técnica</small></div><span className="count-pill">{responded}/{registrations.length}</span></div>
    {registrations.length ? <div className="event-availability-list">{registrations.map((player) => <label key={player.id}>
      <span>{player.shirt_number ? `#${player.shirt_number} · ` : ""}{player.athlete?.full_name ?? "Atleta"}</span>
      <select aria-label={`Disponibilidade de ${player.athlete?.full_name ?? "atleta"}`} value={values[player.id] ?? ""} disabled={busyId === player.id} onChange={(event) => void save(player.id, event.target.value)}>
        <option value="">Sem resposta</option><option value="available">Vai estar</option><option value="unavailable">Não vai estar</option><option value="maybe">Talvez</option>
      </select>
    </label>)}</div> : <p className="training-empty-inline">Adiciona atletas ao plantel para registar disponibilidade.</p>}
  </section>;
}
