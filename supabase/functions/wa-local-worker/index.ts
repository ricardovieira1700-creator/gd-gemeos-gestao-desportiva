import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const actions = new Set(["heartbeat", "state", "claim", "authorize", "finish"]);
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "Método inválido." });
  if (!url || !key) return reply(503, { error: "Serviço não configurado." });
  const secret = req.headers.get("x-worker-secret") ?? "";
  if (secret.length < 32 || secret.length > 256) return reply(401, { error: "Acesso inválido." });
  try {
    const raw = await req.text();
    if (raw.length > 110000) return reply(413, { error: "Pedido demasiado grande." });
    const body = JSON.parse(raw);
    if (!uuid(body.club) || !uuid(body.worker) || !actions.has(body.action) || !body.data || typeof body.data !== "object" || Array.isArray(body.data))
      return reply(400, { error: "Pedido inválido." });
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const authorization = await db.rpc("wa_local_worker_auth", { p_club: body.club, p_secret: secret });
    if (authorization.error || authorization.data !== true) return reply(401, { error: "Acesso inválido." });
    const result = await db.rpc("wa_local_worker", { p_club: body.club, p_worker: body.worker, p_action: body.action, p_data: body.data });
    if (result.error) return reply(400, { error: "Operação recusada." });
    return reply(200, result.data ?? {});
  } catch { return reply(400, { error: "Pedido inválido." }); }
});
