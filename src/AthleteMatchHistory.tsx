import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calculatePlayedSeconds, formatPlayedMinutes } from "./domain/minutes.js";

type Game = { id: string; opponent: string; kickoff_at: string; status: string; actual_duration_seconds: number | null };
type Entry = { match_id: string; squad_role: string; matches: Game | null };
type Event = { match_id: string; sequence_number: number; elapsed_seconds: number; event_type: string; athlete_registration_id: string | null; related_registration_id: string | null };

async function collectRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) {
    const result = await page(from, from + 499);
    if (result.error) throw new Error("Falha ao carregar o histórico.");
    const batch = (result.data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

export default function AthleteMatchHistory({ client, registrationId }: { client: SupabaseClient<any>; registrationId: string }) {
  const [rows, setRows] = useState<{ game: Game; minutes: number | null }[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      setState("loading");
      const entries = await collectRows<Entry>((from, to) => client.from("match_squad")
        .select("match_id,squad_role,matches(id,opponent,kickoff_at,status,actual_duration_seconds)")
        .eq("registration_id", registrationId).order("match_id").range(from, to));
      const games = entries.filter(e => e.matches?.status === "finished");
      const ids = games.map(e => e.match_id);
      const squads: { match_id: string; registration_id: string; squad_role: string }[] = [];
      const events: Event[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const [squadRows, eventRows] = await Promise.all([
          collectRows<(typeof squads)[number]>((from, to) => client.from("match_squad").select("match_id,registration_id,squad_role").in("match_id", batch).order("match_id").order("registration_id").range(from, to)),
          collectRows<Event>((from, to) => client.from("match_events").select("match_id,sequence_number,elapsed_seconds,event_type,athlete_registration_id,related_registration_id").in("match_id", batch).eq("event_type", "substitution").order("match_id").order("sequence_number").range(from, to)),
        ]);
        squads.push(...squadRows); events.push(...eventRows);
      }
      const result = games.map(entry => {
        const game = entry.matches!;
        let minutes: number | null = null;
        if (game.actual_duration_seconds && game.actual_duration_seconds > 0) {
          try {
            const squad = squads.filter(s => s.match_id === game.id).map(s => ({ athleteId: s.registration_id, starter: s.squad_role === "starter" }));
            const subs = events.filter(e => e.match_id === game.id).map(e => ({ elapsedSeconds: e.elapsed_seconds, sequence: e.sequence_number, outgoingAthleteId: e.athlete_registration_id ?? "", incomingAthleteId: e.related_registration_id ?? "" }));
            minutes = formatPlayedMinutes(calculatePlayedSeconds(squad, subs, game.actual_duration_seconds)[registrationId] ?? 0).minutes;
          } catch { /* Incomplete match events cannot yield reliable minutes. */ }
        }
        return { game, minutes };
      }).sort((a,b) => b.game.kickoff_at.localeCompare(a.game.kickoff_at));
      if (active) { setRows(result); setState("ready"); }
    }
    void load().catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, [client, registrationId, revision]);
  return <section className="athlete-match-history"><h3>Minutos por jogo</h3>
    {state === "loading" ? <p className="muted">A carregar jogos…</p> : state === "error" ? <p role="alert">Não foi possível carregar os minutos. <button type="button" className="text-button" onClick={() => setRevision(v => v + 1)}>Tentar novamente</button></p> :
      !rows.length ? <p className="muted">Sem jogos concluídos na inscrição.</p> :
      <ul>{rows.map(({ game, minutes }) => <li key={game.id}><span>vs. {game.opponent}<small>{new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "medium" }).format(new Date(game.kickoff_at))}</small></span><strong>{minutes === null ? "Por apurar" : minutes + "′"}</strong></li>)}</ul>}
  </section>;
}
