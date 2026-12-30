import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import ActionDialog from "./ActionDialog";
import { normalizeSearch as normalize } from "./domain/quick-search.js";

type Destination = "plantel" | "treinos" | "jogos";
type Result = { key: string; label: string; detail: string; destination: Destination | "agenda"; teamId: string; eventId?: string };
type Team = { id: string; teams: { name: string } | null; seasons: { name: string } | null };

export default function StaffQuickTools({ client, teams, areas, onOpen }: {
  client: SupabaseClient<any>; userId: string; teams: Team[]; areas: string[];
  onOpen: (destination: Destination | "agenda", teamId?: string, eventId?: string) => void;
}) {
  const [dialog, setDialog] = useState<"search" | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const ids = useMemo(() => teams.map(t => t.id).sort(), [teams]);
  const teamKey = ids.join(",");
  const areaKey = [...areas].sort().join(",");
  const teamName = (id: string) => teams.find(t => t.id === id)?.teams?.name ?? "Equipa";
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
    {dialog && <ActionDialog label="Pesquisa rápida" onClose={() => setDialog(null)}>
      <section className="panel form-panel quick-tools-dialog">
        <h2>Pesquisa rápida</h2>
        <label>Atletas, equipas ou jogos<input autoFocus type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Escreve pelo menos 2 caracteres" /></label>
        {searchState === "loading" && <p role="status">A pesquisar…</p>}
        {searchState === "error" && <p role="alert">Alguns resultados não carregaram. Tenta novamente.</p>}
        {searchState === "ready" && !results.length && <p>Sem resultados.</p>}
        <div className="quick-tools-list">{results.map(r => <button key={r.key} onClick={() => { setDialog(null); onOpen(r.destination, r.teamId, r.eventId); }}><span>{r.label}<small>{r.detail}</small></span><b>→</b></button>)}</div>
      </section>
    </ActionDialog>}
  </div>;
}

