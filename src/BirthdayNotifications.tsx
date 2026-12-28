import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Birthday = { key: string; name: string; type: string; read: boolean };

export default function BirthdayNotifications({ client, clubId }: { client: SupabaseClient<any>; clubId: string }) {
  const [rows, setRows] = useState<Birthday[]>([]);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const announced = useRef(new Set<string>());
  const unread = rows.filter(row => !row.read);

  useEffect(() => {
    let active = true;
    announced.current.clear();
    setRows([]); setToast(false); setOpen(false);
    async function load() {
      try {
        const { data, error: failure } = await client.rpc("read_club_birthdays", { p_club: clubId });
        if (!active) return;
        if (failure) { setError(true); return; }
        const next = (data ?? []) as Birthday[];
        const fresh = next.some(row => !row.read && !announced.current.has(row.key));
        next.forEach(row => announced.current.add(row.key));
        setRows(next); setError(false);
        if (fresh && !dialog.current?.open) setToast(true);
      } catch { if (active) setError(true); }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    const resume = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", resume);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [client, clubId]);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  async function markRead() {
    if (!unread.length) return;
    const keys = unread.map(row => row.key);
    const { error: failure } = await client.rpc("ack_club_birthdays", { p_club: clubId, p_keys: keys });
    if (failure) { setError(true); return; }
    setRows(current => current.map(row => keys.includes(row.key) ? { ...row, read: true } : row));
    setError(false);
  }
  function show() { setToast(false); setOpen(true); void markRead(); }
  return <>
    <button type="button" className="birthday-bell" onClick={show} aria-label={`Aniversários, ${unread.length} por ler`} title="Aniversários">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20a2 2 0 0 0 4 0"/>
      </svg>
      {!!unread.length && <span className="birthday-count">{unread.length}</span>}
    </button>
    {toast && !!unread.length && <div className="birthday-toast" role="status">
      <button type="button" onClick={show}>{unread.length === 1 ? `Hoje faz anos ${unread[0].name}.` : `Hoje há ${unread.length} aniversários no clube.`} <strong>Ver avisos</strong></button>
      <button type="button" aria-label="Fechar aviso" onClick={() => setToast(false)}>×</button>
    </div>}
    <dialog ref={dialog} className="birthday-dialog" onClose={() => setOpen(false)} aria-labelledby="birthday-title">
      <div className="birthday-dialog-heading"><h2 id="birthday-title">Aniversários de hoje</h2>
        <button type="button" className="button button-secondary" onClick={() => dialog.current?.close()}>Fechar</button></div>
      {error && <p role="alert">Não foi possível atualizar os avisos. Tenta novamente.</p>}
      {rows.length ? <ul>{rows.map(row => <li key={row.key}><strong>{row.name}</strong><span>{row.type}</span></li>)}</ul> : <p>Sem aniversários registados para hoje.</p>}
    </dialog>
  </>;
}
