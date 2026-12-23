import { useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import ActionDialog from "./ActionDialog";
import { normalizeSearch as normalize } from "./domain/quick-search.js";

type Destination = "plantel" | "treinos" | "jogos";
type Result = { key: string; label: string; detail: string; destination: Destination | "agenda"; teamId: string; eventId?: string };
type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };
type Notice = { key: string; text: string; session: string; team: string; time: string };

export default function StaffQuickTools({ client, userId, teams, areas, onOpen }: {
  client: SupabaseClient<any>; userId: string; teams: Team[]; areas: string[];
  onOpen: (destination: Destination | "agenda", teamId?: string, eventId?: string) => void;
}) {
  const [dialog, setDialog] = useState<"search" | "notices" | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [notices, setNotices] = useState<Notice[]>([]);
  const [read, setRead] = useState(false);
  const [noticeError, setNoticeError] = useState(false);
  const seen = useRef(new Map<string, string>());
  const initialized = useRef(false);
  const ids = useMemo(() => teams.map(t => t.id).sort(), [teams]);
  const teamKey = ids.join(",");
  const areaKey = [...areas].sort().join(",");
  const teamName = (id: string) => teams.find(t => t.id === id)?.teams?.name ?? "Equipa";
  useEffect(() => {
    seen.current.clear(); initialized.current = false; setNotices([]); setRead(false);
    let active = true;
    const permissions = areaKey.split(",");
    if (!teamKey || !permissions.includes("training")) return;
    let running = false;
    async function poll() {
      if (running) return;
      running = true;
      try {
        const { data, error } = await client.from("training_sessions").select("id,team_season_id")
          .in("team_season_id", teamKey.split(",")).gte("starts_at", new Date().toISOString()).order("starts_at").limit(15);
        if (error) throw error;
        const responses = await Promise.all((data ?? []).map(async (s: { id: string; team_season_id: string }) => {
          const r = await client.rpc("training_rsvp_admin", { p_session: s.id });
          return { session: s, data: r.data, error: r.error };
        }));
        if (!active) return;
        const incoming: Notice[] = [];
        for (const response of responses) {
          if (response.error) continue;
          for (const member of response.data?.members ?? []) {
            if (!member.responded_at || !member.status) continue;
            const key = response.session.id + ":" + member.registration_id;
            const fingerprint = member.responded_at + ":" + member.status;
            const previous = seen.current.get(key);
            if (initialized.current && previous !== fingerprint) incoming.push({
              key: key + ":" + fingerprint, session: response.session.id, team: response.session.team_season_id,
              time: member.responded_at, text: member.name + (member.status === "confirmed" ? " confirmou presença" : member.status === "absent" ? " comunicou uma ausência" : " está em dúvida"),
            });
            seen.current.set(key, fingerprint);
          }
        }
        initialized.current = true;
        setNoticeError(responses.some(r => r.error));
        if (incoming.length) { setNotices(old => [...incoming, ...old].slice(0, 50)); setRead(false); }
      } catch { if (active) setNoticeError(true); }
      finally { running = false; }
    }
    void poll();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void poll(); }, 60000);
    const resume = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", resume);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [client, userId, teamKey, areaKey]);
  useEffect(() => {
    let active = true;
    const term = normalize(query);
    if (dialog !== "search" || term.length < 2 || !teamKey) { setResults([]); setSearchState("idle"); return; }
    setSearchState("loading");
    const timer = window.setTimeout(async () => {
      try {
        const permissions = areaKey.split(",");
        const ids = teamKey.split(",");
        const empty = Promise.resolve({ data: [], error: null });
        const [players, games] = await Promise.all([
          permissions.includes("roster") ? client.from("registrations").select("id,shirt_number,team_season_id,athlete:athletes(full_name)").in("team_season_id", ids).eq("active", true) : empty,
          permissions.includes("matches") ? client.from("matches").select("id,opponent,team_season_id,kickoff_at").in("team_season_id", ids).order("kickoff_at", { ascending: false }).limit(500) : empty,
        ]);
        if (!active) return;
        const found: Result[] = [
          ...(players.data ?? []).map((p: any) => ({ key: "p:" + p.id, label: p.athlete?.full_name ?? "Atleta", detail: teamName(p.team_season_id) + (p.shirt_number ? " · #" + p.shirt_number : ""), destination: "plantel" as const, teamId: p.team_season_id, eventId: p.id })),
          ...teams.map(t => ({ key: "t:" + t.id, label: t.teams?.name ?? "Equipa", detail: t.seasons?.name ?? "Equipa", destination: "agenda" as const, teamId: t.id })),
          ...(games.data ?? []).map((g: any) => ({ key: "g:" + g.id, label: "vs. " + g.opponent, detail: teamName(g.team_season_id) + " · " + new Date(g.kickoff_at).toLocaleDateString("pt-PT"), destination: "jogos" as const, teamId: g.team_season_id, eventId: g.id })),
        ];
        setResults(found.filter(r => normalize(r.label + " " + r.detail).includes(term)).slice(0, 30));
        setSearchState(players.error || games.error ? "error" : "ready");
      } catch { if (active) setSearchState("error"); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [client, query, dialog, teamKey, areaKey, teams]);
  return <div className="staff-quick-tools">
    <button className="button button-secondary" onClick={() => { setQuery(""); setDialog("search"); }}>Pesquisar</button>
    {areas.includes("training") && <button className="button button-secondary" onClick={() => { setDialog("notices"); setRead(true); }}>Notificações {!read && notices.length > 0 ? "· Novas" : ""}</button>}
    {dialog && <ActionDialog label={dialog === "search" ? "Pesquisa rápida" : "Notificações"} onClose={() => setDialog(null)}>
      <section className="panel form-panel quick-tools-dialog">
      {dialog === "search" ? <>
        <h2>Pesquisa rápida</h2>
        <label>Atletas, equipas ou jogos<input autoFocus type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Escreve pelo menos 2 caracteres" /></label>
        {searchState === "loading" && <p role="status">A pesquisar…</p>}
        {searchState === "error" && <p role="alert">Alguns resultados não carregaram. Tenta novamente.</p>}
        {searchState === "ready" && !results.length && <p>Sem resultados.</p>}
        <div className="quick-tools-list">{results.map(r => <button key={r.key} onClick={() => { setDialog(null); onOpen(r.destination, r.teamId, r.eventId); }}><span>{r.label}<small>{r.detail}</small></span><b>→</b></button>)}</div>
      </> : <>
        <h2>Notificações de treino</h2>
        <p className="muted">Atualizadas enquanto a aplicação está aberta.</p>
        {noticeError && <p role="status">Não foi possível verificar todas as confirmações.</p>}
        {!notices.length && <p>Sem novas respostas nesta sessão.</p>}
        <div className="quick-tools-list">{notices.map(n => <button key={n.key} onClick={() => { setDialog(null); onOpen("treinos", n.team, n.session); }}><span>{n.text}<small>{teamName(n.team)} · {new Date(n.time).toLocaleString("pt-PT")}</small></span><b>→</b></button>)}</div>
      </>}
      </section>
    </ActionDialog>}
  </div>;
}
