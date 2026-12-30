import { parseFixture, parseFixtureIds, parseFpfMatch } from "./parser.mjs";

const base = "https://centroderesultados-as-prd.azurewebsites.net";
const project = Deno.env.get("SUPABASE_URL") ?? "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const response = await fetch(project + "/rest/v1/rpc/" + name, {
    method: "POST", headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" },
    body: JSON.stringify(args), signal: AbortSignal.timeout(20000), redirect: "error",
  });
  if (!response.ok) throw new Error("Falha na operação interna " + name);
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}
async function page(path: string) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!response.ok) throw new Error("A FPF respondeu com o estado " + response.status);
  const body = await response.text();
  if (body.length > 1500000) throw new Error("Página FPF demasiado grande.");
  return body;
}
async function mapLimited<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < items.length) { const i = next++; results[i] = await work(items[i]); }
  }));
  return results;
}
Deno.serve(async req => {
  if (req.method !== "POST") return reply(405, { error: "Método inválido." });
  const secret = req.headers.get("x-fpf-worker-secret") ?? "";
  if (!project || !service || secret.length !== 72) return reply(401, { error: "Acesso inválido." });
  try {
    if (!await rpc("fpf_worker_authorize", { p_secret: secret })) return reply(401, { error: "Acesso inválido." });
    const competition = await page("/Competition/Details?competitionId=30441&seasonId=106");
    const fixtures = parseFixtureIds(competition, "99975");
    const rounds = await mapLimited(fixtures, id => page("/Competition/GetClassificationAndMatchesByFixture?fixtureId=" + id));
    const matches = [...new Map(rounds.flatMap(html => parseFixture(html)).map(m => [m.id, m])).values()];
    if (!matches.length) throw new Error("Nenhum resultado validado na série.");
    const results = await mapLimited(matches, async match => {
      try {
        const payload = parseFpfMatch(await page("/Match/GetMatchInformation?matchId=" + match.id));
        if (payload.homeScore !== match.homeScore || payload.awayScore !== match.awayScore)
          throw new Error("Resultado divergente entre jornada e ficha.");
        // The FPF can show a score before the match has finished.
        if (Date.now() - Date.parse(payload.kickoff.replace(" ", "T") + "Z") < 3 * 3600000)
          return { state: "pending" };
        return await rpc("fpf_import_match", { p_external_id: match.id, p_payload: payload });
      } catch (error) {
        return { state: "error", reason: error instanceof Error ? error.message : "Ficha inválida." };
      }
    });
    const counts: Record<string, number> = {};
    for (const result of results) counts[result.state] = (counts[result.state] ?? 0) + 1;
    const errors = results.filter(r => r.state === "error");
    await rpc("fpf_worker_finish", { p_error: errors.length ? errors.map(r => r.reason).join("; ").slice(0, 300) : null });
    return reply(200, counts);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na sincronização.";
    try { await rpc("fpf_worker_finish", { p_error: message }); } catch { /* preserve original failure */ }
    return reply(500, { error: message });
  }
});
