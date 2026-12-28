import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import ActionDialog from "./ActionDialog";

type Status = "confirmed" | "absent" | "maybe";
type Member = { registration_id: string; name: string; number: number | null; status: Status | null; absence_reason: string | null };
type AdminData = { token: string; members: Member[] };
type PublicData = { title: string; starts_at: string; venue: string | null; team: string; open: boolean };
const choices: { value: Status; label: string }[] = [
  { value: "confirmed", label: "Vou ao treino" },
  { value: "absent", label: "Não vou" },
  { value: "maybe", label: "Ainda não sei" },
];
const dateLabel = (date: string) => new Intl.DateTimeFormat("pt-PT", {
  timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short",
}).format(new Date(date));

export function trainingRsvpParams() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.has("rsvp") ? { token: params.get("rsvp") ?? "", code: params.get("code") ?? "" } : null;
}

function shareUrl(token: string, code = "") {
  const url = new URL(window.location.href);
  url.hash = new URLSearchParams({ rsvp: token, ...(code ? { code } : {}) }).toString();
  return url.toString();
}

async function copyText(value: string) {
  if (!navigator.clipboard) throw new Error("Clipboard unavailable");
  await navigator.clipboard.writeText(value);
}

export function TrainingRsvpManager({ client, sessionId, onClose }: {
  client: SupabaseClient<any>; sessionId: string; onClose: () => void;
}) {
  const [data, setData] = useState<AdminData | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [filter, setFilter] = useState<Status | "pending" | "all">("all");
  const generation = useRef(0);
  const rotating = useRef(false);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    setData(null);
    setMessage("");
    setBusy(true);
    setFilter("all");
    async function refresh(prepare = false) {
      if (refreshing || rotating.current) return;
      refreshing = true;
      const current = generation.current;
      try {
        if (prepare) {
          const { error } = await client.rpc("prepare_training_rsvp", { p_session: sessionId });
          if (error) throw error;
        }
        const result = await client.rpc("training_rsvp_admin", { p_session: sessionId });
        if (result.error || !result.data) throw result.error || new Error("Sem respostas.");
        if (active && current === generation.current) setData(result.data as AdminData);
      } catch {
        if (active && current === generation.current) setMessage(prepare
          ? "Não foi possível preparar a ligação. Verifica o acesso ao treino."
          : "Não foi possível atualizar as respostas. Tenta novamente.");
      } finally {
        refreshing = false;
        if (active && current === generation.current) setBusy(false);
      }
    }
    void refresh(true);
    const interval = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; generation.current++; window.clearInterval(interval); };
  }, [client, sessionId]);

  async function copy(value: string) {
    try { await copyText(value); setMessage("Ligação copiada."); }
    catch { setMessage("Não foi possível copiar. Seleciona a ligação apresentada."); }
  }
  async function rotate() {
    if (rotating.current) return;
    rotating.current = true;
    generation.current++;
    setBusy(true);
    try {
      const result = await client.rpc("prepare_training_rsvp", { p_session: sessionId, p_rotate: true });
      if (result.error) throw result.error;
      setData(null);
      const updated = await client.rpc("training_rsvp_admin", { p_session: sessionId });
      if (updated.error || !updated.data) throw updated.error || new Error("Sem ligação.");
      setData(updated.data as AdminData);
      setMessage("Ligação renovada. A anterior deixou de funcionar.");
    } catch {
      setMessage("Não foi possível confirmar a renovação. Atualiza as respostas antes de partilhar.");
    } finally {
      rotating.current = false;
      setConfirmRotate(false); setBusy(false);
    }
  }
  const link = data ? shareUrl(data.token) : "";
  const count = (status: Status | null) => data?.members.filter(m => m.status === status).length ?? 0;
  return <ActionDialog label="Confirmações do treino" onClose={onClose}>
    <div className="rsvp-view">
      <p className="eyebrow">Antes do treino</p><h2>Confirmações de presença</h2>
      <p className="muted">Partilha a ligação no grupo. Os jogadores podem responder com o nome completo, sem criar conta.</p>
      {busy && <p role="status">A preparar…</p>}
      {data && <>
        <label>Ligação do grupo<input readOnly value={link} onFocus={e => e.currentTarget.select()} /></label>
        <div className="rsvp-actions">
          <button className="button button-primary" onClick={() => void copy(link)}>Copiar ligação</button>
          <a className="button button-secondary" href={`https://wa.me/?text=${encodeURIComponent("Confirma a tua presença no treino: " + link + " · Indica o teu nome completo para responderes.")}`} target="_blank" rel="noreferrer">Partilhar no WhatsApp</a>
        </div>
        <div className="rsvp-counts" aria-label="Filtrar respostas">
          {([["confirmed", "Confirmados"], ["absent", "Ausentes"], ["maybe", "Em dúvida"], ["pending", "Sem resposta"]] as const).map(([key, label]) =>
            <button type="button" className="rsvp-count-button" key={key} aria-pressed={filter === key}
              onClick={() => setFilter(filter === key ? "all" : key)}>
              <strong>{count(key === "pending" ? null : key)}</strong><small>{label}</small>
            </button>)}
        </div>
        <div className="rsvp-list-heading">
          <h3>{filter === "all" ? "Respostas do plantel" : ({ confirmed: "Jogadores confirmados", absent: "Jogadores ausentes", maybe: "Jogadores em dúvida", pending: "Sem resposta" })[filter]}</h3>
          {filter !== "all" && <button type="button" className="text-button" onClick={() => setFilter("all")}>Ver todos</button>}
        </div>
        <p className="muted">Seleciona um contador para ver os respetivos jogadores. As respostas são dadas através da ligação do grupo.</p>
        <div className="rsvp-members">{data.members.filter(member => filter === "all" || (filter === "pending" ? member.status === null : member.status === filter)).map(member => <div key={member.registration_id}>
          <span><strong>{member.number ? `#${member.number} · ` : ""}{member.name}</strong><small>{choices.find(c => c.value === member.status)?.label ?? "Sem resposta"}</small>{member.absence_reason && <small>Motivo: {member.absence_reason}</small>}</span>
        </div>)}</div>
        {!data.members.filter(member => filter === "all" || (filter === "pending" ? member.status === null : member.status === filter)).length && <p>Sem jogadores neste estado.</p>}
        {confirmRotate ? <div className="rsvp-actions"><span>A ligação antiga deixará de funcionar.</span><button className="button button-secondary" disabled={busy} onClick={() => void rotate()}>Confirmar renovação</button><button className="text-button" onClick={() => setConfirmRotate(false)}>Cancelar</button></div>
          : <button className="text-button" onClick={() => setConfirmRotate(true)}>Renovar ligação do grupo</button>}
      </>}
      {message && <p role="status" className="toast-banner">{message}</p>}
    </div>
  </ActionDialog>;
}

export default function TrainingRsvpPage({ client, token }: { client: SupabaseClient<any>; token: string; code: string }) {
  const [data, setData] = useState<PublicData | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<Status | null>(null);
  useEffect(() => {
    let active = true;
    setData(null); setError(""); setStatus(null); setSelected(null);
    async function load() {
      try {
        const result = await client.rpc("training_rsvp_public", { p_token: token });
        if (!active) return;
        if (result.error || !result.data) setError("Esta ligação é inválida ou já foi renovada.");
        else setData(result.data as PublicData);
      } catch {
        if (active) setError("Não foi possível carregar o treino. Tenta novamente.");
      }
    }
    void load();
    return () => { active = false; };
  }, [client, token]);
  async function respond(value: Status) {
    if (name.trim().length < 3) { setError("Indica o teu nome completo."); return; }
    if (value === "absent" && !reason.trim()) { setError("Escreve o motivo da ausência."); return; }
    setBusy(true); setError("");
    try {
      const result = await client.rpc("submit_training_group_rsvp", {
        p_token: token, p_name: name.trim(), p_status: value, p_reason: value === "absent" ? reason.trim() : null,
      });
      if (result.error || !result.data) setError("Não foi possível guardar. Confirma o nome com o treinador e tenta novamente.");
      else setStatus(value);
    } catch {
      setError("Não foi possível guardar a resposta. Verifica a ligação e tenta novamente.");
    } finally {
      setBusy(false);
    }
  }
  function choose(value: Status) {
    setError(""); setSelected(value);
    if (value !== "absent") void respond(value);
  }
  return <main className="setup-page"><section className="setup-card rsvp-view">
    <img className="brand-logo-image" src="/gd-gemeos-logo.png" alt="GD Gémeos" />
    <p className="eyebrow">GD Gémeos · Treino</p><h1>Confirmar presença</h1>
    {data && <><h2>{data.title}</h2><p>{data.team} · {dateLabel(data.starts_at)}</p>{data.venue && <p>{data.venue}</p>}
      {!data.open ? <p>As confirmações deste treino estão encerradas.</p> : <>
        <label>Nome completo<input value={name} maxLength={160} autoComplete="name" onChange={event => { setName(event.target.value); setStatus(null); }} /></label>
        <p>Escolhe a tua resposta. Podes alterá-la enquanto o treino estiver aberto.</p>
        <div className="rsvp-actions">{choices.map(choice => <button key={choice.value} disabled={busy} aria-pressed={selected === choice.value}
          className={selected === choice.value ? "button button-primary" : "button button-secondary"} onClick={() => choose(choice.value)}>{choice.label}</button>)}</div>
        {selected === "absent" && <form className="rsvp-view" onSubmit={event => { event.preventDefault(); void respond("absent"); }}>
          <label>Motivo da ausência<textarea required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} placeholder="Escreve o motivo" /></label>
          <button type="submit" className="button button-primary" disabled={busy}>Guardar ausência</button>
        </form>}
        {status && <p role="status">Resposta guardada.</p>}
      </>}</>}
    {!data && !error && <p role="status">A carregar treino…</p>}
    {error && <p role="alert" className="toast-banner">{error}</p>}
  </section></main>;
}
