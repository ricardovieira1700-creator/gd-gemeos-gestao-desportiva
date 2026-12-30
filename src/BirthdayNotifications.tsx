import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import ActionDialog from "./ActionDialog";

export type NoticeDestination = "club" | "deadlines" | "roster" | "training" | "matches";
type Notice = {
  notice_key: string; category: string; title: string; detail: string; occurred_at: string;
  destination: NoticeDestination; team_id: string | null; source_id: string | null; read: boolean;
};

export default function ClubNotifications({ client, clubId, userId, onOpen }: {
  client: SupabaseClient<any>; clubId: string; userId: string;
  onOpen?: (destination: NoticeDestination, teamId?: string, sourceId?: string) => void;
}) {
  const [rows, setRows] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("Todas");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const { data, error: failure } = await client.rpc("read_staff_notifications", { p_club: clubId });
      if (id !== request.current) return;
      if (failure) throw failure;
      setRows((data ?? []) as Notice[]); setError("");
    } catch {
      if (id === request.current) setError("Não foi possível atualizar as notificações.");
    } finally { if (id === request.current) setLoading(false); }
  }, [client, clubId, userId]);

  useEffect(() => {
    setRows([]); setLoading(true); setOpen(false); setCategory("Todas"); setError("");
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      ++request.current; clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh);
    };
  }, [load]);

  const unread = rows.filter(row => !row.read);
  const categories = ["Todas", ...Array.from(new Set(rows.map(row => row.category))).sort((a,b) => a.localeCompare(b, "pt-PT"))];
  const shown = category === "Por ler" ? unread : category === "Todas" ? rows : rows.filter(row => row.category === category);
  async function acknowledge(keys: string[]) {
    if (!keys.length) return true;
    setBusy(true);
    try {
      const { error: failure } = await client.rpc("ack_staff_notifications", { p_club: clubId, p_keys: keys });
      if (failure) throw failure;
      ++request.current;
      setRows(old => old.map(row => keys.includes(row.notice_key) ? { ...row, read: true } : row));
      setError(""); return true;
    } catch { setError("Não foi possível marcar como lida."); return false; }
    finally { setBusy(false); }
  }
  async function select(row: Notice) {
    if (!row.read && !await acknowledge([row.notice_key])) return;
    if (onOpen) {
      setOpen(false);
      onOpen(row.destination, row.team_id ?? undefined, row.source_id ?? undefined);
    }
  }
  return <>
    <button type="button" className="birthday-bell" onClick={() => { setOpen(true); setCategory("Todas"); void load(); }}
      aria-label={`Notificações, ${unread.length} por ler`} title="Notificações">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20a2 2 0 0 0 4 0"/>
      </svg>
      {!!unread.length && <span className="birthday-count">{unread.length > 99 ? "99+" : unread.length}</span>}
    </button>
    {open && <ActionDialog label="Notificações" onClose={() => setOpen(false)}>
      <section className="notification-center">
        <div className="panel-heading"><div><h2>Notificações</h2><p className="muted">{unread.length} por ler</p></div></div>
        <div className="notification-filters">
          {["Por ler", ...categories].map(c => <button type="button" key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}
        </div>
        <div className="notification-actions">
          <button type="button" className="button button-secondary button-small" disabled={busy || !unread.length} onClick={() => void acknowledge(unread.map(r => r.notice_key))}>Marcar todas como lidas</button>
          <button type="button" className="button button-secondary button-small" onClick={() => void load()}>Atualizar</button>
        </div>
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">A carregar…</p>}
        {!loading && !shown.length && !error && <p className="muted">Sem notificações nesta categoria.</p>}
        <div className="notification-list">{shown.map(row => <button type="button" key={row.notice_key}
          className={row.read ? "notice-read" : "notice-unread"} disabled={busy} onClick={() => void select(row)}>
          <span><small>{row.category} {!row.read && "· Por ler"}</small><strong>{row.title}</strong><span>{row.detail}</span></span>
          {onOpen && <b aria-hidden="true">→</b>}
        </button>)}</div>
      </section>
    </ActionDialog>}
  </>;
}
