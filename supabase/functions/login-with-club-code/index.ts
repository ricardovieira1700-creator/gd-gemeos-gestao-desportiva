import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";

function readKeySet(envName: string): string {
  const value = Deno.env.get(envName);
  if (!value) return "";
  try {
    const keys = JSON.parse(value) as Record<string, string>;
    return keys.default ?? "";
  } catch {
    return "";
  }
}

const publishableKey = readKeySet("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
const secretKey = readKeySet("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const secretSalt = secretKey;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function keyOnlyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.delete("Authorization");
  return fetch(input, { ...init, headers });
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function invalidCredentials(): Response {
  return jsonResponse({ error: "ID do clube ou palavra-passe inválidos." }, 401);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !publishableKey || !secretKey) {
    console.error("Login endpoint is missing Supabase environment variables.");
    return jsonResponse({ error: "Serviço de autenticação indisponível." }, 503);
  }

  let payload: { login_code?: unknown; password?: unknown };
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalidCredentials();
    payload = body as { login_code?: unknown; password?: unknown };
  } catch {
    return invalidCredentials();
  }

  const loginCode = typeof payload.login_code === "string" ? payload.login_code.trim().toUpperCase() : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!loginCode || loginCode.length > 32 || !password || password.length > 256) return invalidCredentials();

  const ipAddress = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown";
  const ipHash = await sha256(`${secretSalt}:${ipAddress}`);

  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: keyOnlyFetch },
  });
  const signInClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: keyOnlyFetch },
  });

  const { data: withinRateLimit, error: rateLimitError } = await adminClient.rpc("consume_club_login_attempt", {
    p_ip_hash: ipHash,
  });
  if (rateLimitError || withinRateLimit !== true) {
    if (rateLimitError) console.error("Club login rate-limit check failed.");
    return rateLimitError
      ? jsonResponse({ error: "Serviço de autenticação indisponível." }, 503)
      : jsonResponse({ error: "Demasiadas tentativas. Tenta novamente mais tarde." }, 429);
  }

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, is_active")
    .eq("login_code", loginCode)
    .maybeSingle();

  let email: string | null = null;
  if (!profileError && profile?.is_active === true) {
    const { data: authUser, error: authUserError } = await adminClient.auth.admin.getUserById(profile.id);
    if (!authUserError) email = authUser.user.email ?? null;
  }

  const authEmail = email ?? `unknown-${await sha256(loginCode)}@invalid.example`;
  const { data: authData, error: authError } = await signInClient.auth.signInWithPassword({
    email: authEmail,
    password,
  });

  if (!profile?.is_active || !email || authError || !authData.session) return invalidCredentials();

  return jsonResponse({
    access_token: authData.session.access_token,
    refresh_token: authData.session.refresh_token,
  }, 200);
});
