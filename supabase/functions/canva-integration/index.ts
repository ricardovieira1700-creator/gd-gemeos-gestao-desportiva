import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
function secretKey() {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""; }
  catch { return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""; }
}
const site = (Deno.env.get("APP_SITE_URL") || "https://gd-gemeos.vercel.app").replace(/\/$/, "");
const callback = `${url}/functions/v1/canva-integration`;
const clientId = Deno.env.get("CANVA_CLIENT_ID") ?? "";
const clientSecret = Deno.env.get("CANVA_CLIENT_SECRET") ?? "";
const headers = { "Access-Control-Allow-Origin": site, "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info", "Access-Control-Allow-Methods": "POST,OPTIONS", "Cache-Control": "no-store", "Vary": "Origin" };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers });
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));
async function token(params: Record<string, string>) {
  const res = await fetch("https://api.canva.com/rest/v1/oauth/token", {
    method: "POST", headers: { Authorization: "Basic " + btoa(clientId + ":" + clientSecret), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error("Canva recusou a autorização. Volta a ligar a conta.");
  const data = await res.json();
  if (!data.access_token || !data.refresh_token) throw new Error("Resposta de autorização inválida.");
  return { access_token: data.access_token as string, refresh_token: data.refresh_token as string, expires_at: new Date(Date.now() + Number(data.expires_in) * 1000).toISOString(), refresh_until: null };
}
async function canva(path: string, access: string, body?: unknown) {
  const res = await fetch("https://api.canva.com/rest/v1/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + access, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!res.ok) throw new Error("O Canva não conseguiu aceder ao design. Confirma a conta e as permissões.");
  return await res.json();
}
async function resolveDesign(input: unknown): Promise<string | null> {
  if (typeof input !== "string" || input.length > 500) return null;
  const direct = input.match(/^(D[A-Za-z0-9]{7,39})$/);
  if (direct) return direct[1];
  let url: URL;
  try { url = new URL(input); } catch { return null; }
  for (let i = 0; i < 5; i++) {
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !["canva.link", "www.canva.com", "canva.com"].includes(url.hostname)) return null;
    const design = url.pathname.match(/^\/design\/(D[A-Za-z0-9]{7,39})(?:\/|$)/);
    if (design && url.hostname !== "canva.link") return design[1];
    if (url.hostname !== "canva.link") return null;
    const response = await fetch(url.toString(), { redirect: "manual", signal: AbortSignal.timeout(8000) });
    const location = response.headers.get("location");
    if (!location || response.status < 300 || response.status >= 400) return null;
    url = new URL(location, url);
  }
  return null;
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (!url || !secretKey()) return reply({ error: "Serviço indisponível." }, 503);
  const db = createClient(url, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const incoming = new URL(req.url);
  const redirect = (state: string) => Response.redirect(`${site}/?canva=${state}`, 303);
  try {
    if (req.method === "GET") {
      if (!clientId || !clientSecret) return redirect("unconfigured");
      const state = incoming.searchParams.get("state") ?? "";
      const code = incoming.searchParams.get("code");
      if (!state || !code) return redirect("cancelled");
      const { data: saved, error } = await db.from("club_canva_oauth_states").delete().eq("state", state).gt("expires_at", new Date().toISOString()).select("club_id,verifier").maybeSingle();
      if (error || !saved) return redirect("expired");
      const credentials = await token({ grant_type: "authorization_code", code, code_verifier: saved.verifier, redirect_uri: callback });
      const { error: saveError } = await db.from("club_canva_connections").upsert({ club_id: saved.club_id, ...credentials, updated_at: new Date().toISOString() });
      return redirect(saveError ? "error" : "connected");
    }
    if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
    const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (!bearer) return reply({ error: "Inicia sessão." }, 401);
    const { data: auth, error: authError } = await db.auth.getUser(bearer);
    if (authError || !auth.user) return reply({ error: "Sessão inválida." }, 401);
    const { data: profile } = await db.from("profiles").select("id,club_id,role,is_active").eq("id", auth.user.id).maybeSingle();
    if (!profile || profile.role !== "admin" || !profile.is_active) return reply({ error: "Acesso reservado à direção." }, 403);
    const body = await req.json();
    if (body.action === "status") {
      const { data } = await db.from("club_canva_connections").select("club_id").eq("club_id", profile.club_id).maybeSingle();
      return reply({ configured: Boolean(clientId && clientSecret), connected: Boolean(data) });
    }
    if (body.action === "resolve") {
      const designId = await resolveDesign(body.url);
      return designId ? reply({ design_id: designId }) : reply({ error: "Usa uma ligação canva.link ou o endereço do design no Canva." }, 400);
    }
    if (!clientId || !clientSecret) return reply({ error: "A integração Canva ainda precisa de ser configurada." }, 503);
    if (body.action === "connect") {
      const state = random(), verifier = random();
      const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      const { error } = await db.from("club_canva_oauth_states").insert({ state, verifier, club_id: profile.club_id, expires_at: new Date(Date.now() + 600000).toISOString() });
      if (error) throw new Error("Não foi possível iniciar a ligação.");
      const authUrl = new URL("https://www.canva.com/api/oauth/authorize");
      authUrl.search = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: callback, scope: "design:meta:read design:content:read", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
      return reply({ url: authUrl.toString() });
    }
    if (body.action === "disconnect") {
      const { data: connection } = await db.from("club_canva_connections").select("access_token").eq("club_id", profile.club_id).maybeSingle();
      if (connection) {
        await fetch("https://api.canva.com/rest/v1/oauth/revoke", { method: "POST", headers: { Authorization: "Basic " + btoa(clientId + ":" + clientSecret), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: connection.access_token }) }).catch(() => undefined);
      }
      const { error } = await db.from("club_canva_connections").delete().eq("club_id", profile.club_id);
      if (error) throw new Error("Não foi possível desligar a conta.");
      return reply({ success: true });
    }
    if (body.action !== "import" || !/^[A-Za-z0-9]{8,40}$/.test(body.design_id ?? "") || !Number.isInteger(body.page) || body.page < 1 || body.page > 100) return reply({ error: "Design ou página inválidos." }, 400);
    const { data: connection } = await db.from("club_canva_connections").select("*").eq("club_id", profile.club_id).maybeSingle();
    if (!connection) return reply({ error: "Liga primeiro a conta Canva." }, 409);
    let access = connection.access_token;
    if (Date.parse(connection.expires_at) < Date.now() + 60000) {
      const { data: lease } = await db.from("club_canva_connections").update({ refresh_until: new Date(Date.now()+30000).toISOString() }).eq("club_id", profile.club_id).or(`refresh_until.is.null,refresh_until.lt.${new Date().toISOString()}`).select("club_id").maybeSingle();
      if (!lease) return reply({ error: "A ligação está a ser atualizada. Tenta novamente." }, 409);
      try {
        const fresh = await token({ grant_type: "refresh_token", refresh_token: connection.refresh_token });
        const { error } = await db.from("club_canva_connections").update({ ...fresh, updated_at: new Date().toISOString() }).eq("club_id", profile.club_id);
        if (error) throw new Error("Volta a ligar a conta Canva.");
        access = fresh.access_token;
      } catch {
        await db.from("club_canva_connections").update({ refresh_until: null }).eq("club_id", profile.club_id);
        throw new Error("Não foi possível renovar a ligação. Volta a ligar o Canva.");
      }
    }
    const name = typeof body.name === "string" ? body.name.trim().slice(0,120) : "";
    if (!name) return reply({ error: "Indica um nome para o modelo." }, 400);
    const started = await canva("exports", access, { design_id: body.design_id, format: { type: "png", pages: [body.page] } });
    let job = started.job;
    for (let i=0; job?.status === "in_progress" && i<20; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      job = (await canva("exports/" + encodeURIComponent(job.id), access)).job;
    }
    if (job?.status !== "success" || !job.urls?.[0]) throw new Error("A exportação não terminou. Tenta novamente.");
    const imageUrl = new URL(job.urls[0]);
    if (imageUrl.protocol !== "https:" || !/(^|\.)canva\.com$/.test(imageUrl.hostname)) throw new Error("Endereço de exportação inválido.");
    const imageResponse = await fetch(imageUrl, { redirect: "error" });
    if (!imageResponse.ok || Number(imageResponse.headers.get("content-length") ?? 0) > 20971520) throw new Error("Não foi possível obter a imagem.");
    const bytes = new Uint8Array(await imageResponse.arrayBuffer());
    if (bytes.length > 20971520 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) throw new Error("Imagem inválida ou demasiado grande.");
    const path = `${profile.club_id}/marketing/${crypto.randomUUID()}.png`;
    const { error: uploadError } = await db.storage.from("club-documents").upload(path, bytes, { contentType: "image/png" });
    if (uploadError) throw new Error("Não foi possível guardar a imagem.");
    const { error: insertError } = await db.from("club_marketing_templates").insert({ club_id: profile.club_id, name, file_path: path, created_by: profile.id });
    if (insertError) { await db.storage.from("club-documents").remove([path]); throw new Error("Não foi possível guardar o modelo."); }
    return reply({ success: true });
  } catch (error) {
    if (req.method === "GET") return redirect("error");
    return reply({ error: error instanceof Error ? error.message : "Não foi possível concluir a operação." }, 400);
  }
});
