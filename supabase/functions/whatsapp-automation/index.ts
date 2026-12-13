import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const publishableKey = readKeySet("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
const secretKey = readKeySet("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const graphVersion = "v27.0";
const timezone = "Europe/Lisbon";
const allowedOrigins = new Set(["https://gd-gemeos.vercel.app", "http://localhost:5173", "http://127.0.0.1:5173"]);

type Profile = { id: string; club_id: string; role: string; is_active: boolean };
type PlatformConfig = {
  access_token: string | null;
  phone_number_id: string | null;
  waba_id: string | null;
  verify_token: string | null;
  app_secret: string | null;
  dispatch_secret: string | null;
};
type Member = {
  id: string; club_id: string; full_name: string; member_number: number;
  member_type: string; phone: string | null; active: boolean;
  date_of_birth: string | null; membership_renewal_date: string | null;
  whatsapp_opt_in_at: string | null; whatsapp_opt_out_at: string | null;
  whatsapp_opt_in_source: string | null; whatsapp_opt_in_purpose: string | null;
};
type Due = {
  id: string; member_id: string; amount: number; due_date: string;
  season_name: string | null;
};
type Payment = { id: string; membership_due_id: string; amount: number; paid_at: string };
type Template = {
  id: string; club_id: string; name: string; meta_name: string; language: string;
  category: "utility" | "marketing" | "authentication"; body: string;
  status: string; meta_template_id: string | null; revision: number;
};
type Automation = {
  id: string; club_id: string; trigger_type: string; enabled: boolean;
  template_id: string | null; time_local: string; days_offset: number;
  frequency_days: number; active_members_only: boolean;
};
type Campaign = {
  id: string; club_id: string; title: string; body: string; status: string;
  send_type: string; audience_filter: string; audience_member_type: string | null;
  recipient_member_ids: string[] | null; active_only: boolean;
  template_id: string | null; template_revision: number | null;
  template_category: string | null; template_variables: string[] | null;
  scheduled_at: string; whatsapp_template_name: string;
  whatsapp_template_language: string; automation_event_id: string | null;
};
type AutomationEvent = {
  id: string; club_id: string; automation_id: string; member_id: string;
  membership_due_id: string | null; member_payment_id: string | null;
  event_key: string; status: string; attempts: number; communication_id: string | null;
  processing_at: string | null;
};

const variableSamples: Record<string, string> = {
  nome: "Maria Silva", primeiro_nome: "Maria", numero_socio: "42",
  valor_divida: "25,00", ano_quota: "2026/2027",
  data_pagamento: "12/12/2026", data_vencimento: "31/12/2026",
};
const allowedVariables = new Set(Object.keys(variableSamples));

class RequestError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status = 400, code: string | null = null) {
    super(message); this.status = status; this.code = code;
  }
}

function readKeySet(envName: string): string {
  const value = Deno.env.get(envName);
  if (!value) return "";
  try { return (JSON.parse(value) as Record<string, string>).default ?? ""; } catch { return ""; }
}

function corsHeaders(origin: string | null): Record<string, string> {
  const accepted = origin && (allowedOrigins.has(origin)
    || /^https:\/\/gd-gemeos-[a-z0-9-]+-gd-gemeos\.vercel\.app$/.test(origin))
    ? origin : "https://gd-gemeos.vercel.app";
  return {
    "Access-Control-Allow-Origin": accepted,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hub-signature-256, x-automation-key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

function fail(message: string, status = 400, code: string | null = null): never {
  throw new RequestError(message, status, code);
}

function constantTimeEqual(left: string, right: string): boolean {
  if (!left || !right) return false;
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  return diff === 0;
}

function normalizePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("00")) digits = digits.replace(/^00/, "");
  if (digits.length === 9) digits = `351${digits}`;
  return /^\d{10,15}$/.test(digits) ? `+${digits}` : null;
}

function hasCurrentConsent(member: Member): boolean {
  if (!member.whatsapp_opt_in_at || !member.whatsapp_opt_in_source || !member.whatsapp_opt_in_purpose
      || member.whatsapp_opt_in_source === "legacy_unverified") return false;
  if (!member.whatsapp_opt_out_at) return true;
  return Date.parse(member.whatsapp_opt_in_at) > Date.parse(member.whatsapp_opt_out_at);
}

function firstName(value: string): string { return value.trim().split(/\s+/)[0] ?? ""; }

function templateVariables(body: string): string[] {
  const variables: string[] = [];
  for (const match of body.matchAll(/{{\s*([a-z_]+)\s*}}/g)) {
    const key = match[1];
    if (!allowedVariables.has(key)) fail(`A variável {{${key}}} não é suportada.`);
    if (!variables.includes(key)) variables.push(key);
  }
  return variables;
}

function metaBody(body: string, keys: string[]) {
  const positions = new Map(keys.map((key, index) => [key, index + 1]));
  return body.replace(/{{\s*([a-z_]+)\s*}}/g, (_match, key: string) => {
    const position = positions.get(key);
    if (!position) fail(`A variável {{${key}}} não é suportada.`);
    return `{{${position}}}`;
  });
}

function dateParts(date = new Date()) {
  const items = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => items.find((item) => item.type === type)?.value ?? "00";
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

function localDateKey(date = new Date()) {
  const parts = dateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function localClock(date = new Date()) {
  const parts = dateParts(date);
  return `${parts.hour}:${parts.minute}`;
}

function addDays(date: string, days: number) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function daysBetween(left: string, right: string) {
  const a = new Date(`${left}T12:00:00Z`).getTime();
  const b = new Date(`${right}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

function datePt(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-PT", { timeZone: timezone, day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function euro(value: number) {
  return value.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function safeProviderError(error: unknown) {
  const message = error instanceof Error ? error.message : "A Meta não aceitou o pedido.";
  return message.replace(/(access_token|appsecret|app_secret|token)=?[^&\s]*/gi, "$1=[ocultado]").slice(0, 500);
}

function createAdminClient(): SupabaseClient {
  return createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function currentProfile(request: Request, admin: SupabaseClient): Promise<Profile> {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization || !publishableKey) fail("Inicia sessão para continuar.", 401);
  const caller = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) fail("A sessão expirou. Inicia sessão novamente.", 401);
  const { data, error } = await admin.from("profiles").select("id, club_id, role, is_active").eq("id", userData.user.id).maybeSingle();
  if (error || !data || data.is_active !== true) fail("A conta não tem acesso ativo.", 403);
  return data as Profile;
}

function requireClub(profile: Profile, clubId: string) {
  if (!clubId || profile.club_id !== clubId) fail("Sem permissão para este clube.", 403);
}

function requireAdmin(profile: Profile) {
  if (profile.role !== "admin") fail("Só a direção pode executar esta ação.", 403);
}

function requireCommunicationsRole(profile: Profile) {
  if (!profile.is_active || !["admin", "secretary"].includes(profile.role)) fail("Sem permissão para gerir comunicações.", 403);
}

async function platformConfig(admin: SupabaseClient, clubId: string): Promise<PlatformConfig | null> {
  const { data, error } = await admin.rpc("read_whatsapp_platform_config", { p_club_id: clubId });
  if (error) fail("Não foi possível ler a configuração segura da Meta.", 500);
  return (Array.isArray(data) ? data[0] : data) as PlatformConfig | null;
}

async function graphRequest<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${path}`, {
    ...init,
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
  });
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string; code?: number }; [key: string]: unknown };
  if (!response.ok || payload.error) {
    const message = payload.error?.message ?? `A Meta respondeu HTTP ${response.status}.`;
    throw new RequestError(safeProviderError(new Error(message)), response.status || 502, String(payload.error?.code ?? response.status));
  }
  return payload as T;
}

async function validateMetaConnection(token: string, phoneId: string, wabaId: string) {
  if (token.length < 20 || token.length > 5000 || !/^\d{5,30}$/.test(phoneId) || !/^\d{5,30}$/.test(wabaId)) {
    fail("Indica um Access Token, Phone Number ID e WABA ID válidos.");
  }
  const [phone, business, phoneList] = await Promise.all([
    graphRequest<{ id: string; display_phone_number?: string; verified_name?: string }>(token, `${phoneId}?fields=id,display_phone_number,verified_name`),
    graphRequest<{ id: string; name?: string }>(token, `${wabaId}?fields=id,name`),
    graphRequest<{ data?: { id: string; display_phone_number?: string; verified_name?: string }[] }>(token, `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100`),
  ]);
  const linkedPhone = phoneList.data?.find((item) => item.id === phoneId);
  if (phone.id !== phoneId || !linkedPhone) fail("O Phone Number ID não pertence à WhatsApp Business Account indicada.", 400, "phone_waba_mismatch");
  return {
    phone_number_id: phoneId,
    waba_id: wabaId,
    display_phone_number: phone.display_phone_number ?? linkedPhone.display_phone_number ?? null,
    business_name: business.name ?? phone.verified_name ?? linkedPhone.verified_name ?? null,
  };
}

async function loadTemplate(admin: SupabaseClient, clubId: string, templateId: string): Promise<Template> {
  const { data, error } = await admin.from("whatsapp_templates")
    .select("id, club_id, name, meta_name, language, category, body, status, meta_template_id, revision")
    .eq("club_id", clubId).eq("id", templateId).maybeSingle();
  if (error || !data) fail("Não encontrei esse modelo local.", 404);
  return data as Template;
}

function sampleValue(key: string) { return variableSamples[key] ?? "Exemplo"; }

function normalizeMetaStatus(status: string): string {
  const value = status.toLowerCase();
  if (["approved", "pending", "rejected", "paused", "disabled", "archived"].includes(value)) return value;
  if (value === "in_appeal" || value === "pending_deletion" || value === "limit_exceeded") return "pending";
  return "pending";
}

function categoryFromMeta(category: string | undefined, fallback: Template["category"]): Template["category"] {
  const value = (category ?? "").toLowerCase();
  return ["utility", "marketing", "authentication"].includes(value) ? value as Template["category"] : fallback;
}

async function callWebhookConfigs(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("list_whatsapp_webhook_configs");
  if (error) fail("Não foi possível validar a configuração do webhook.", 500);
  return (data ?? []) as { club_id: string; waba_id: string; verify_token: string; app_secret: string }[];
}

async function hmacSha256Hex(secret: string, bytes: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function webhookGet(request: Request, admin: SupabaseClient, headers: Record<string, string>) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const challenge = url.searchParams.get("hub.challenge");
  const supplied = url.searchParams.get("hub.verify_token") ?? "";
  if (mode !== "subscribe" || !challenge || !supplied) return new Response("Não autorizado", { status: 403, headers });
  const configs = await callWebhookConfigs(admin);
  if (!configs.some((config) => config.verify_token && constantTimeEqual(config.verify_token, supplied))) {
    return new Response("Não autorizado", { status: 403, headers });
  }
  return new Response(challenge, { status: 200, headers: { ...headers, "Content-Type": "text/plain" } });
}

async function saveWebhookReceipt(admin: SupabaseClient, clubId: string, eventKey: string, eventType: string) {
  const { error } = await admin.from("club_whatsapp_webhook_receipts").insert({ club_id: clubId, event_key: eventKey, event_type: eventType });
  if (error?.code === "23505") return false;
  if (error) fail("Não foi possível registar o evento da Meta.", 500);
  return true;
}

function statusTimestamp(value: string | number | undefined) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? new Date(numeric * 1000).toISOString() : new Date().toISOString();
}

function statusRank(status: string) {
  return ({ pending: 0, sending: 0, sent: 1, delivered: 2, read: 3, failed: 3, skipped: 3, cancelled: 3 } as Record<string, number>)[status] ?? 0;
}

async function applyMetaStatus(admin: SupabaseClient, clubId: string, statusItem: Record<string, unknown>) {
  const providerId = String(statusItem.id ?? "");
  const incoming = String(statusItem.status ?? "").toLowerCase();
  if (!providerId || !["sent", "delivered", "read", "failed"].includes(incoming)) return;
  const time = statusTimestamp(statusItem.timestamp as string | number | undefined);
  const errorInfo = Array.isArray(statusItem.errors) ? statusItem.errors[0] as Record<string, unknown> | undefined : undefined;
  const failureText = errorInfo ? String(errorInfo.message ?? errorInfo.title ?? "A Meta marcou a mensagem como falhada.").slice(0, 500) : null;
  const { data: delivery } = await admin.from("club_message_deliveries")
    .select("id,status,delivered_at,read_at")
    .eq("club_id", clubId).eq("provider_message_id", providerId).maybeSingle();
  if (delivery) {
    const next = incoming === "failed" ? "failed" : incoming;
    if (statusRank(next) >= statusRank(delivery.status)) {
      const patch: Record<string, unknown> = {};
      if (next === "sent") patch.status = "sent";
      if (next === "delivered") { patch.status = "delivered"; patch.delivered_at = time; }
      if (next === "read") { patch.status = "read"; patch.delivered_at = delivery.delivered_at ?? time; patch.read_at = time; }
      if (next === "failed") { patch.status = "failed"; patch.last_error = failureText; patch.failure_code = `meta_${String(errorInfo?.code ?? "failed")}`; }
      const pricing = statusItem.pricing as Record<string, unknown> | undefined;
      if (pricing?.category) patch.pricing_category = String(pricing.category).toLowerCase();
      const { error } = await admin.from("club_message_deliveries").update(patch).eq("id", delivery.id);
      if (error) fail("Não foi possível atualizar o estado de entrega.", 500);
    }
  }
  const testPatch: Record<string, unknown> = { status: incoming };
  if (incoming === "delivered") testPatch.delivered_at = time;
  if (incoming === "read") { testPatch.delivered_at = time; testPatch.read_at = time; }
  if (incoming === "failed") testPatch.error_message = failureText;
  await admin.from("club_whatsapp_test_messages").update(testPatch)
    .eq("club_id", clubId).eq("provider_message_id", providerId);
}

async function handleStopRequest(admin: SupabaseClient, clubId: string, message: Record<string, unknown>) {
  const body = message.text && typeof message.text === "object" ? String((message.text as Record<string, unknown>).body ?? "") : "";
  if (!/^(stop|parar|cancelar|sair|remover)$/i.test(body.trim())) return;
  const phone = normalizePhone(String(message.from ?? ""));
  const incomingId = String(message.id ?? "");
  if (!phone || !incomingId) return;
  const isNew = await saveWebhookReceipt(admin, clubId, `inbound:${incomingId}`, "inbound_opt_out");
  if (!isNew) return;
  const { data: members, error } = await admin.from("club_members")
    .select("id, phone").eq("club_id", clubId).eq("member_type", "associate").not("phone", "is", null).limit(5000);
  if (error) fail("Não foi possível processar o pedido de cancelamento.", 500);
  const matches = (members ?? []).filter((item: { id: string; phone: string | null }) => normalizePhone(item.phone) === phone);
  for (const member of matches) {
    const { error: updateError } = await admin.from("club_members").update({
      whatsapp_opt_out_at: new Date().toISOString(), whatsapp_opt_out_source: "whatsapp_inbound_stop",
    }).eq("id", member.id).eq("club_id", clubId);
    if (updateError) fail("Não foi possível concluir o cancelamento WhatsApp.", 500);
  }
}

async function handleTemplateStatus(admin: SupabaseClient, clubId: string, event: Record<string, unknown>) {
  const name = String(event.message_template_name ?? event.name ?? "");
  const language = String(event.message_template_language ?? event.language ?? "");
  const metaId = String(event.message_template_id ?? event.id ?? "");
  const rawStatus = String(event.event ?? event.status ?? "pending");
  if (!name || !language) return;
  const status = normalizeMetaStatus(rawStatus);
  const reason = event.reason ? String(event.reason).slice(0, 500) : null;
  const quality = event.message_template_quality_score ? String(event.message_template_quality_score) : null;
  const { error } = await admin.from("whatsapp_templates").update({
    status, meta_template_id: metaId || undefined, approval_reason: reason, quality_score: quality, updated_at: new Date().toISOString(),
  }).eq("club_id", clubId).eq("meta_name", name).eq("language", language);
  if (error) fail("Não foi possível atualizar o estado do modelo.", 500);
}

async function webhookPost(request: Request, admin: SupabaseClient, headers: Record<string, string>) {
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > 1_000_000) return jsonResponse({ error: "Payload demasiado grande." }, 413, headers);
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  const match = /^sha256=([a-f0-9]{64})$/i.exec(signature);
  if (!match) return jsonResponse({ error: "Assinatura Meta em falta." }, 401, headers);
  const configs = await callWebhookConfigs(admin);
  const verified = [] as typeof configs;
  for (const config of configs) {
    if (!config.app_secret) continue;
    const digest = await hmacSha256Hex(config.app_secret, raw);
    if (constantTimeEqual(digest, match[1].toLowerCase())) verified.push(config);
  }
  if (!verified.length) return jsonResponse({ error: "Assinatura Meta inválida." }, 401, headers);
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>; }
  catch { return jsonResponse({ error: "Payload JSON inválido." }, 400, headers); }
  const configuredByWaba = new Map(verified.map((item) => [item.waba_id, item]));
  const entries = Array.isArray(payload.entry) ? payload.entry as Record<string, unknown>[] : [];
  for (const entry of entries) {
    const config = configuredByWaba.get(String(entry.id ?? ""));
    if (!config) continue;
    const changes = Array.isArray(entry.changes) ? entry.changes as Record<string, unknown>[] : [];
    for (const change of changes) {
      const value = change.value && typeof change.value === "object" ? change.value as Record<string, unknown> : {};
      const statuses = Array.isArray(value.statuses) ? value.statuses as Record<string, unknown>[] : [];
      for (const item of statuses) {
        const key = `status:${String(item.id ?? "")}:${String(item.status ?? "")}:${String(item.timestamp ?? "")}`;
        if (await saveWebhookReceipt(admin, config.club_id, key, "message_status")) await applyMetaStatus(admin, config.club_id, item);
      }
      const messages = Array.isArray(value.messages) ? value.messages as Record<string, unknown>[] : [];
      for (const message of messages) await handleStopRequest(admin, config.club_id, message);
      const templateEvent = value.message_template_status_update as Record<string, unknown> | undefined;
      if (templateEvent) {
        const key = `template:${String(templateEvent.message_template_id ?? templateEvent.id ?? "")}:${String(templateEvent.event ?? templateEvent.status ?? "")}:${String(value.timestamp ?? "")}`;
        if (await saveWebhookReceipt(admin, config.club_id, key, "template_status")) await handleTemplateStatus(admin, config.club_id, templateEvent);
      }
    }
  }
  return jsonResponse({ received: true }, 200, headers);
}

async function loadFinance(admin: SupabaseClient, clubId: string, memberIds: string[]) {
  if (!memberIds.length) return { dues: [] as Due[], payments: [] as Payment[], summaryByMember: new Map<string, { balance: number; overdueBalance: number; hasDues: boolean; dueWithBalance: Due | null; latestPayment: Payment | null }>() };
  const { data: dueRows, error: dueError } = await admin.from("membership_dues")
    .select("id, member_id, amount, due_date, seasons(name)")
    .eq("club_id", clubId).in("member_id", memberIds).limit(5000);
  if (dueError) fail("Não foi possível confirmar o estado atual das quotas.", 500);
  const dues: Due[] = (dueRows ?? []).map((row: any) => ({
    id: row.id, member_id: row.member_id, amount: Number(row.amount), due_date: row.due_date,
    season_name: Array.isArray(row.seasons) ? row.seasons[0]?.name ?? null : row.seasons?.name ?? null,
  }));
  const dueIds = dues.map((due) => due.id);
  let payments: Payment[] = [];
  if (dueIds.length) {
    const { data, error } = await admin.from("member_payments")
      .select("id, membership_due_id, amount, paid_at").eq("club_id", clubId).in("membership_due_id", dueIds).limit(10000);
    if (error) fail("Não foi possível confirmar os pagamentos registados.", 500);
    payments = (data ?? []).map((payment: any) => ({ ...payment, amount: Number(payment.amount) })) as Payment[];
  }
  const paymentByDue = new Map<string, number>();
  for (const payment of payments) paymentByDue.set(payment.membership_due_id, (paymentByDue.get(payment.membership_due_id) ?? 0) + payment.amount);
  const today = localDateKey();
  const summaryByMember = new Map<string, { balance: number; overdueBalance: number; hasDues: boolean; dueWithBalance: Due | null; latestPayment: Payment | null }>();
  for (const memberId of memberIds) {
    const memberDues = dues.filter((due) => due.member_id === memberId);
    const dueBalances = memberDues.map((due) => ({ ...due, balance: Math.max(0, due.amount - (paymentByDue.get(due.id) ?? 0)) }));
    const balance = dueBalances.reduce((sum, due) => sum + due.balance, 0);
    const overdueBalance = dueBalances.filter((due) => due.due_date < today).reduce((sum, due) => sum + due.balance, 0);
    const dueWithBalance = dueBalances.filter((due) => due.balance > 0).sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null;
    const memberPayments = payments.filter((payment) => memberDues.some((due) => due.id === payment.membership_due_id));
    memberPayments.sort((a, b) => b.paid_at.localeCompare(a.paid_at));
    summaryByMember.set(memberId, { balance, overdueBalance, hasDues: memberDues.length > 0, dueWithBalance, latestPayment: memberPayments[0] ?? null });
  }
  return { dues, payments, summaryByMember };
}

function templateValues(member: Member, summary: { balance: number; dueWithBalance: Due | null; latestPayment: Payment | null }) {
  const due = summary.dueWithBalance;
  return {
    nome: member.full_name,
    primeiro_nome: firstName(member.full_name),
    numero_socio: String(member.member_number),
    valor_divida: euro(summary.balance),
    ano_quota: due?.season_name ?? due?.due_date.slice(0, 4) ?? "—",
    data_pagamento: datePt(summary.latestPayment?.paid_at),
    data_vencimento: datePt(due?.due_date),
  };
}

function renderMessage(body: string, values: Record<string, string>) {
  return body.replace(/{{\s*([a-z_]+)\s*}}/g, (_match, key: string) => {
    if (!allowedVariables.has(key)) fail(`A variável {{${key}}} não é suportada.`);
    return values[key] ?? "—";
  });
}

async function sendMetaTemplate(config: PlatformConfig, phone: string, template: Template, keys: string[], values: Record<string, string>, opaqueId?: string) {
  if (!config.access_token || !config.phone_number_id) fail("A integração WhatsApp não está configurada.", 503);
  const body: Record<string, unknown> = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: phone.replace(/\D/g, ""),
    type: "template",
    template: {
      name: template.meta_name,
      language: { code: template.language },
      ...(keys.length ? { components: [{
        type: "body",
        parameters: keys.map((key) => ({ type: "text", text: values[key] ?? "—" })),
      }] } : {}),
    },
    ...(opaqueId ? { biz_opaque_callback_data: opaqueId } : {}),
  };
  try {
    const result = await graphRequest<{ messages?: { id?: string }[] }>(config.access_token, `${config.phone_number_id}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const id = result.messages?.[0]?.id;
    if (!id) throw new RequestError("A Meta não devolveu um identificador de mensagem.", 502, "missing_message_id");
    return id;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(safeProviderError(error), 502, "delivery_unknown");
  }
}

async function currentProfileForAction(request: Request, admin: SupabaseClient, clubId: string, allowed: "admin" | "communications") {
  const profile = await currentProfile(request, admin);
  requireClub(profile, clubId);
  if (allowed === "admin") requireAdmin(profile);
  else requireCommunicationsRole(profile);
  return profile;
}

async function handleTestConnection(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  const profile = await currentProfileForAction(request, admin, clubId, "admin");
  void profile;
  const token = typeof body.access_token === "string" ? body.access_token.trim() : "";
  const phoneId = typeof body.phone_number_id === "string" ? body.phone_number_id.trim() : "";
  const wabaId = typeof body.waba_id === "string" ? body.waba_id.trim() : "";
  try {
    const result = await validateMetaConnection(token, phoneId, wabaId);
    return { connected: true, ...result };
  } catch (error) { fail(error instanceof Error ? error.message : "Não foi possível validar a conta Meta.", error instanceof RequestError ? error.status : 502); }
}

async function handleConfigure(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  await currentProfileForAction(request, admin, clubId, "admin");
  const token = typeof body.access_token === "string" ? body.access_token.trim() : "";
  const phoneId = typeof body.phone_number_id === "string" ? body.phone_number_id.trim() : "";
  const wabaId = typeof body.waba_id === "string" ? body.waba_id.trim() : "";
  const verifyToken = typeof body.verify_token === "string" ? body.verify_token.trim() : "";
  const appSecret = typeof body.app_secret === "string" ? body.app_secret.trim() : "";
  if (verifyToken.length < 16 || verifyToken.length > 512 || appSecret.length < 16 || appSecret.length > 512) fail("O Verify Token e o App Secret devem ter entre 16 e 512 caracteres.");
  let connection: Awaited<ReturnType<typeof validateMetaConnection>>;
  try { connection = await validateMetaConnection(token, phoneId, wabaId); }
  catch (error) { fail(error instanceof Error ? error.message : "Não foi possível validar a conta Meta.", error instanceof RequestError ? error.status : 502); }
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const dispatchSecret = Array.from(randomBytes, (value) => value.toString(16).padStart(2, "0")).join("");
  const { error } = await admin.rpc("configure_whatsapp_platform", {
    p_club_id: clubId,
    p_access_token: token,
    p_phone_number_id: phoneId,
    p_waba_id: wabaId,
    p_verify_token: verifyToken,
    p_app_secret: appSecret,
    p_project_url: supabaseUrl,
    p_publishable_key: publishableKey,
    p_dispatch_secret: dispatchSecret,
    p_display_phone_number: connection.display_phone_number,
    p_business_name: connection.business_name,
  });
  if (error) {
    console.error("WhatsApp credentials could not be stored in Vault.", error.message);
    fail("A ligação Meta foi validada, mas não foi possível guardá-la no Vault.", 500);
  }
  return { success: true, configured: true, settings: { ...connection, connected: true, last_verified_at: new Date().toISOString(), last_connection_error: null } };
}

async function handleStatus(request: Request, admin: SupabaseClient, clubId: string) {
  const profile = await currentProfileForAction(request, admin, clubId, "communications");
  void profile;
  const { data: configured, error: configError } = await admin.rpc("whatsapp_platform_is_configured", { p_club_id: clubId });
  if (configError) fail("Não foi possível verificar a configuração da Meta.", 500);
  const { data: settings } = await admin.from("club_whatsapp_settings")
    .select("phone_number_id,waba_id,display_phone_number,business_name,connected,last_verified_at,last_connection_error")
    .eq("club_id", clubId).maybeSingle();
  return { configured: Boolean(configured), settings };
}

async function handleSubmitTemplate(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  await currentProfileForAction(request, admin, clubId, "admin");
  const templateId = String(body.template_id ?? "");
  const template = await loadTemplate(admin, clubId, templateId);
  if (!["local", "rejected"].includes(template.status)) fail("Só podes submeter modelos locais ou rejeitados. Se a Meta já recebeu o modelo, cria uma nova revisão.");
  const config = await platformConfig(admin, clubId);
  if (!config?.access_token || !config.waba_id) fail("Configura e testa primeiro a ligação à Meta.", 503);
  const variables = templateVariables(template.body);
  const components = [{
    type: "BODY",
    text: metaBody(template.body, variables),
    ...(variables.length ? { example: { body_text: [variables.map(sampleValue)] } } : {}),
  }];
  const payload = await graphRequest<{ id?: string; status?: string; category?: string }>(config.access_token, `${config.waba_id}/message_templates`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: template.meta_name,
      language: template.language,
      category: template.category.toUpperCase(),
      allow_category_change: true,
      components,
    }),
  });
  const { error } = await admin.from("whatsapp_templates").update({
    status: normalizeMetaStatus(payload.status ?? "PENDING"),
    meta_template_id: payload.id ?? null,
    category: categoryFromMeta(payload.category, template.category),
    approval_reason: null,
    updated_at: new Date().toISOString(),
  }).eq("id", template.id).eq("club_id", clubId);
  if (error) fail("A Meta recebeu o modelo, mas não consegui atualizar o estado local.", 500);
  return { submitted: true, status: payload.status ?? "PENDING", id: payload.id ?? null };
}

async function handleSyncTemplates(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  await currentProfileForAction(request, admin, clubId, "admin");
  const config = await platformConfig(admin, clubId);
  if (!config?.access_token || !config.waba_id) fail("Configura primeiro a ligação à Meta.", 503);
  const params = new URLSearchParams({ fields: "id,name,status,category,language,quality_score,rejected_reason", limit: "100" });
  let next: string | null = `https://graph.facebook.com/${graphVersion}/${config.waba_id}/message_templates?${params}`;
  let updated = 0;
  let pageCount = 0;
  while (next && pageCount < 10) {
    pageCount += 1;
    const url = new URL(next);
    if (url.protocol !== "https:" || url.hostname !== "graph.facebook.com") fail("A Meta devolveu uma página de modelos inválida.", 502);
    const response = await fetch(url.toString(), { headers: { Authorization: `Bearer ${config.access_token}` }, signal: AbortSignal.timeout(20_000) });
    const payload = await response.json().catch(() => ({})) as { data?: Record<string, unknown>[]; paging?: { next?: string }; error?: { message?: string; code?: number } };
    if (!response.ok || payload.error) fail(safeProviderError(new Error(payload.error?.message ?? `A Meta respondeu HTTP ${response.status}.`)), response.status || 502);
    for (const remote of payload.data ?? []) {
      const name = String(remote.name ?? "");
      const language = String(remote.language ?? "");
      if (!name || !language) continue;
      const score = remote.quality_score && typeof remote.quality_score === "object"
        ? String((remote.quality_score as Record<string, unknown>).score ?? "")
        : remote.quality_score ? String(remote.quality_score) : null;
      const { error } = await admin.from("whatsapp_templates").update({
        status: normalizeMetaStatus(String(remote.status ?? "pending")),
        meta_template_id: String(remote.id ?? "") || null,
        category: categoryFromMeta(String(remote.category ?? ""), "utility"),
        quality_score: score,
        approval_reason: remote.rejected_reason ? String(remote.rejected_reason).slice(0, 500) : null,
        updated_at: new Date().toISOString(),
      }).eq("club_id", clubId).eq("meta_name", name).eq("language", language);
      if (error) fail("Não foi possível sincronizar o estado de um modelo local.", 500);
      updated += 1;
    }
    next = payload.paging?.next ?? null;
  }
  return { updated };
}

async function handleTestMessage(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  const profile = await currentProfileForAction(request, admin, clubId, "admin");
  if (body.recipient_opt_in_confirmed !== true) fail("Confirma a autorização explícita do titular do número.");
  const phone = normalizePhone(String(body.phone ?? ""));
  if (!phone) fail("O número de telefone não é válido.");
  const template = await loadTemplate(admin, clubId, String(body.template_id ?? ""));
  if (template.status !== "approved") fail("Só é possível usar um modelo aprovado pela Meta.");
  const config = await platformConfig(admin, clubId);
  if (!config?.access_token || !config.phone_number_id) fail("Configura e testa primeiro a ligação à Meta.", 503);
  const keys = templateVariables(template.body);
  const values = { ...variableSamples };
  values.nome = "Teste GD Gémeos"; values.primeiro_nome = "Teste"; values.numero_socio = "TESTE";
  let messageId: string | null = null;
  let errorMessage: string | null = null;
  try { messageId = await sendMetaTemplate(config, phone, template, keys, values); }
  catch (error) { errorMessage = safeProviderError(error); }
  const { error: insertError } = await admin.from("club_whatsapp_test_messages").insert({
    club_id: clubId,
    recipient_phone: phone,
    template_id: template.id,
    provider_message_id: messageId,
    status: messageId ? "sent" : "failed",
    error_message: errorMessage,
    recipient_opt_in_at: new Date().toISOString(),
    opt_in_purpose: "Mensagem de teste confirmada pelo administrador no painel WhatsApp.",
    created_by: profile.id,
  });
  if (insertError) fail(messageId ? "A Meta aceitou o teste, mas não consegui guardar o registo." : errorMessage ?? "O teste falhou.", 502);
  if (!messageId) fail(errorMessage ?? "A Meta não aceitou a mensagem de teste.", 502);
  return { success: true, provider_message_id: messageId };
}

async function getFinanceForMember(admin: SupabaseClient, clubId: string, memberId: string) {
  return loadFinance(admin, clubId, [memberId]);
}

async function insertAutomationEvent(admin: SupabaseClient, automation: Automation, memberId: string, eventKey: string, dueId: string | null = null, paymentId: string | null = null) {
  const { error } = await admin.from("club_whatsapp_automation_events").upsert({
    club_id: automation.club_id, automation_id: automation.id, member_id: memberId,
    membership_due_id: dueId, member_payment_id: paymentId, event_key: eventKey,
    status: "queued", attempts: 0,
  }, { onConflict: "automation_id,event_key", ignoreDuplicates: true });
  if (error) fail("Não foi possível agendar um evento WhatsApp automático.", 500);
}

async function generateRecurringEvents(admin: SupabaseClient, configuredClubIds: string[]) {
  if (!configuredClubIds.length) return 0;
  const { data, error } = await admin.from("club_whatsapp_automations")
    .select("id, club_id, trigger_type, enabled, template_id, time_local, days_offset, frequency_days, active_members_only")
    .in("club_id", configuredClubIds).eq("enabled", true);
  if (error) fail("Não foi possível carregar as automatizações ativas.", 500);
  const automations = (data ?? []) as Automation[];
  const today = localDateKey();
  const clock = localClock();
  let queued = 0;
  for (const automation of automations) {
    if (["welcome", "payment_confirmation"].includes(automation.trigger_type)) continue;
    if (clock < automation.time_local.slice(0, 5)) continue;
    const { data: members, error: memberError } = await admin.from("club_members")
      .select("id, club_id, full_name, member_number, member_type, phone, active, date_of_birth, membership_renewal_date, whatsapp_opt_in_at, whatsapp_opt_out_at, whatsapp_opt_in_source, whatsapp_opt_in_purpose")
      .eq("club_id", automation.club_id).eq("member_type", "associate")
      .limit(5000);
    if (memberError) fail("Não foi possível selecionar os sócios das automatizações.", 500);
    const memberRows = ((members ?? []) as Member[]).filter((member) => !automation.active_members_only || member.active);

    if (automation.trigger_type === "birthday") {
      for (const member of memberRows) {
        if (!member.date_of_birth || member.date_of_birth.slice(5, 10) !== today.slice(5, 10)) continue;
        await insertAutomationEvent(admin, automation, member.id, `birthday:${today}:${member.id}`); queued += 1;
      }
      continue;
    }
    if (automation.trigger_type === "annual_renewal") {
      const target = addDays(today, automation.days_offset);
      for (const member of memberRows) {
        if (member.membership_renewal_date?.slice(0, 10) !== target) continue;
        await insertAutomationEvent(admin, automation, member.id, `renewal:${member.id}:${target}`); queued += 1;
      }
      continue;
    }
    if (!["due_before", "overdue_notice", "monthly_overdue"].includes(automation.trigger_type)) continue;
    const finance = await loadFinance(admin, automation.club_id, memberRows.map((member) => member.id));
    for (const due of finance.dues) {
      const member = memberRows.find((candidate) => candidate.id === due.member_id);
      const summary = finance.summaryByMember.get(due.member_id);
      const dueBalance = Math.max(0, due.amount - finance.payments.filter((payment) => payment.membership_due_id === due.id).reduce((sum, payment) => sum + payment.amount, 0));
      if (!member || !summary || dueBalance <= 0) continue;
      if (automation.trigger_type === "due_before") {
        const dueDate = addDays(today, automation.days_offset);
        if (due.due_date !== dueDate) continue;
        await insertAutomationEvent(admin, automation, member.id, `due-before:${due.id}:${due.due_date}`, due.id); queued += 1;
      } else {
        const overdueDays = daysBetween(due.due_date, today);
        if (overdueDays < Math.max(1, automation.days_offset)) continue;
        if (automation.trigger_type === "overdue_notice") {
          await insertAutomationEvent(admin, automation, member.id, `overdue:${due.id}`, due.id); queued += 1;
        } else {
          const frequency = Math.max(1, automation.frequency_days);
          if (overdueDays % frequency !== 0) continue;
          await insertAutomationEvent(admin, automation, member.id, `monthly-overdue:${due.id}:${Math.floor(overdueDays / frequency)}`, due.id); queued += 1;
        }
      }
    }
  }
  return queued;
}

async function processAutomationEvents(admin: SupabaseClient, configuredClubIds: string[]) {
  if (!configuredClubIds.length) return 0;
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 5 * 60_000).toISOString();
  const [queuedResult, staleResult] = await Promise.all([
    admin.from("club_whatsapp_automation_events").select("id,club_id,automation_id,member_id,membership_due_id,member_payment_id,event_key,status,attempts,communication_id,processing_at")
      .eq("status", "queued").in("club_id", configuredClubIds).order("created_at").limit(50),
    admin.from("club_whatsapp_automation_events").select("id,club_id,automation_id,member_id,membership_due_id,member_payment_id,event_key,status,attempts,communication_id,processing_at")
      .eq("status", "processing").in("club_id", configuredClubIds).lt("processing_at", staleBefore).order("processing_at").limit(50),
  ]);
  if (queuedResult.error || staleResult.error) fail("Não foi possível carregar a fila de automatizações.", 500);
  const events = [...(queuedResult.data ?? []), ...(staleResult.data ?? [])] as AutomationEvent[];
  let processed = 0;
  for (const event of events) {
    let claimQuery = admin.from("club_whatsapp_automation_events").update({
      status: "processing", processing_at: now.toISOString(), attempts: event.attempts + 1,
    }).eq("id", event.id).eq("status", event.status).select("id").maybeSingle();
    if (event.status === "processing") claimQuery = admin.from("club_whatsapp_automation_events").update({
      status: "processing", processing_at: now.toISOString(), attempts: event.attempts + 1,
    }).eq("id", event.id).eq("status", "processing").lt("processing_at", staleBefore).select("id").maybeSingle();
    const { data: claim, error: claimError } = await claimQuery;
    if (claimError || !claim) continue;
    try {
      const [automationResult, templateResult, memberResult] = await Promise.all([
        admin.from("club_whatsapp_automations").select("id,club_id,trigger_type,enabled,template_id,time_local,days_offset,frequency_days,active_members_only").eq("id", event.automation_id).maybeSingle(),
        admin.from("whatsapp_templates").select("id,club_id,name,meta_name,language,category,body,status,meta_template_id,revision").eq("id", (await admin.from("club_whatsapp_automations").select("template_id").eq("id", event.automation_id).maybeSingle()).data?.template_id ?? "").maybeSingle(),
        admin.from("club_members").select("id,club_id,full_name,member_number,member_type,phone,active,date_of_birth,membership_renewal_date,whatsapp_opt_in_at,whatsapp_opt_out_at,whatsapp_opt_in_source,whatsapp_opt_in_purpose").eq("id", event.member_id).maybeSingle(),
      ]);
      const automation = automationResult.data as Automation | null;
      const template = templateResult.data as Template | null;
      const member = memberResult.data as Member | null;
      const skip = async (reason: string) => {
        await admin.from("club_whatsapp_automation_events").update({ status: "skipped", skip_reason: reason, processed_at: new Date().toISOString() }).eq("id", event.id);
      };
      if (!automation?.enabled) { await skip("A automatização foi desativada."); continue; }
      if (!template || template.status !== "approved") { await skip("O modelo ainda não está aprovado pela Meta."); continue; }
      if (!member || member.member_type !== "associate" || (automation.active_members_only && !member.active)) { await skip("O sócio não pertence ao segmento ativo da regra."); continue; }
      if (!hasCurrentConsent(member) || !normalizePhone(member.phone)) { await skip("Sem autorização WhatsApp válida ou telefone válido."); continue; }
      if (localClock() < automation.time_local.slice(0, 5)) {
        await admin.from("club_whatsapp_automation_events").update({ status: "queued", processing_at: null }).eq("id", event.id);
        continue;
      }
      const finance = await getFinanceForMember(admin, event.club_id, event.member_id);
      const summary = finance.summaryByMember.get(member.id) ?? { balance: 0, overdueBalance: 0, hasDues: false, dueWithBalance: null, latestPayment: null };
      if (["due_before", "overdue_notice", "monthly_overdue"].includes(automation.trigger_type)) {
        const due = finance.dues.find((item) => item.id === event.membership_due_id);
        const balance = due ? Math.max(0, due.amount - finance.payments.filter((payment) => payment.membership_due_id === due.id).reduce((sum, payment) => sum + payment.amount, 0)) : 0;
        if (!due || balance <= 0) { await skip("A quota já está regularizada; o estado foi confirmado antes do envio."); continue; }
      }
      const keys = templateVariables(template.body);
      const existing = await admin.from("club_communications").select("id").eq("automation_event_id", event.id).maybeSingle();
      let communicationId = existing.data?.id as string | undefined;
      if (!communicationId) {
        const { data: communication, error: insertError } = await admin.from("club_communications").insert({
          club_id: event.club_id,
          title: template.name,
          body: template.body,
          audience_member_type: "associate",
          active_only: automation.active_members_only,
          audience_filter: "selected",
          recipient_member_ids: [member.id],
          template_id: template.id,
          template_revision: template.revision,
          template_variables: keys,
          template_category: template.category,
          send_type: "automation",
          status: "scheduled",
          scheduled_at: now.toISOString(),
          whatsapp_template_name: template.meta_name,
          whatsapp_template_language: template.language,
          automation_event_id: event.id,
        }).select("id").single();
        if (insertError) {
          const retryExisting = await admin.from("club_communications").select("id").eq("automation_event_id", event.id).maybeSingle();
          if (!retryExisting.data?.id) throw insertError;
          communicationId = retryExisting.data.id;
        } else communicationId = communication.id;
      }
      await admin.from("club_whatsapp_automation_events").update({ communication_id: communicationId, processing_at: new Date().toISOString() }).eq("id", event.id);
      processed += 1;
    } catch (error) {
      console.error("Automation event processing failed.", safeProviderError(error));
      await admin.from("club_whatsapp_automation_events").update({ status: "failed", skip_reason: "Falha ao criar a campanha automática.", processed_at: new Date().toISOString() }).eq("id", event.id);
    }
  }
  return processed;
}

function segmentSkipReason(campaign: Campaign, member: Member, summary: { balance: number; overdueBalance: number; hasDues: boolean }) {
  if (campaign.audience_member_type && member.member_type !== campaign.audience_member_type) return "Fora do tipo de destinatário selecionado.";
  if (campaign.audience_filter === "active" && !member.active) return "O sócio deixou de estar ativo.";
  if (campaign.audience_filter === "inactive" && member.active) return "O sócio foi reativado depois da seleção.";
  if (campaign.audience_filter === "arrears" && summary.overdueBalance <= 0) return "A quota foi regularizada antes do envio.";
  if (campaign.audience_filter === "regularized" && (!summary.hasDues || summary.balance > 0)) return "O estado da quota mudou depois da seleção.";
  if (campaign.audience_filter === "birthdays" && member.date_of_birth?.slice(5, 10) !== localDateKey().slice(5, 10)) return "A data já não corresponde ao aniversário de hoje.";
  if (campaign.active_only && !member.active) return "Sócio inativo excluído da campanha.";
  return null;
}

async function prepareCampaign(admin: SupabaseClient, campaign: Campaign) {
  const memberIds = Array.isArray(campaign.recipient_member_ids) ? [...new Set(campaign.recipient_member_ids)] : [];
  if (!memberIds.length) {
    await admin.from("club_communications").update({ status: "failed", send_error: "A campanha não tem destinatários guardados." }).eq("id", campaign.id);
    return { targeted: 0, eligible: 0 };
  }
  const { data, error } = await admin.from("club_members")
    .select("id,club_id,full_name,member_number,member_type,phone,active,date_of_birth,membership_renewal_date,whatsapp_opt_in_at,whatsapp_opt_out_at,whatsapp_opt_in_source,whatsapp_opt_in_purpose")
    .eq("club_id", campaign.club_id).in("id", memberIds);
  if (error) fail("Não foi possível selecionar os destinatários.", 500);
  const members = (data ?? []) as Member[];
  if (campaign.audience_member_type === "associate") {
    for (const id of memberIds) if (!members.some((item) => item.id === id)) continue;
  }
  const template = campaign.template_id ? await loadTemplate(admin, campaign.club_id, campaign.template_id) : null;
  if (campaign.template_id && (!template || template.status !== "approved" || template.revision !== campaign.template_revision
      || template.meta_name !== campaign.whatsapp_template_name || template.language !== campaign.whatsapp_template_language)) {
    await admin.from("club_communications").update({ status: "failed", send_error: "O modelo foi alterado ou deixou de estar aprovado depois do agendamento." }).eq("id", campaign.id);
    if (campaign.automation_event_id) await admin.from("club_whatsapp_automation_events").update({ status: "failed", skip_reason: "O modelo não estava aprovado na hora do envio.", processed_at: new Date().toISOString() }).eq("id", campaign.automation_event_id);
    return { targeted: members.length, eligible: 0 };
  }
  const finance = await loadFinance(admin, campaign.club_id, members.map((member) => member.id));
  const keys = campaign.template_variables?.length ? campaign.template_variables : templateVariables(campaign.body);
  const rows = members.map((member) => {
    const summary = finance.summaryByMember.get(member.id) ?? { balance: 0, overdueBalance: 0, hasDues: false, dueWithBalance: null, latestPayment: null };
    const phone = normalizePhone(member.phone);
    const skipReason = segmentSkipReason(campaign, member, summary)
      ?? (!hasCurrentConsent(member) ? "Sem autorização WhatsApp ativa com origem e finalidade registadas." : null)
      ?? (!phone ? "Número de telefone inválido ou em falta." : null);
    const values = templateValues(member, summary);
    return {
      club_id: campaign.club_id,
      communication_id: campaign.id,
      member_id: member.id,
      phone_e164: phone,
      status: skipReason ? "skipped" : "pending",
      last_error: skipReason,
      rendered_message: renderMessage(campaign.body, values),
      pricing_category: campaign.template_category,
    };
  });
  if (rows.length) {
    const { error: insertError } = await admin.from("club_message_deliveries")
      .upsert(rows, { onConflict: "communication_id,member_id", ignoreDuplicates: true });
    if (insertError) fail("Não foi possível preparar a fila individual.", 500);
  }
  return { targeted: members.length, eligible: rows.filter((row) => row.status === "pending").length, variableKeys: keys };
}

async function loadCurrentTemplate(admin: SupabaseClient, campaign: Campaign) {
  if (!campaign.template_id) {
    return {
      id: "legacy", club_id: campaign.club_id, name: campaign.title,
      meta_name: campaign.whatsapp_template_name, language: campaign.whatsapp_template_language,
      category: campaign.template_category ?? "utility", body: campaign.body,
      status: "approved", meta_template_id: null, revision: campaign.template_revision ?? 1,
    } as Template;
  }
  return loadTemplate(admin, campaign.club_id, campaign.template_id);
}

function countryPrefix(phone: string) { return phone.startsWith("+351") ? "351" : null; }

async function estimateRate(admin: SupabaseClient, clubId: string, phone: string, category: string) {
  const prefix = countryPrefix(phone);
  if (!prefix) return { rate: null, currency: null };
  const { data } = await admin.from("club_whatsapp_rates").select("unit_rate,currency")
    .eq("club_id", clubId).eq("country_calling_code", prefix).eq("category", category)
    .lte("effective_from", localDateKey()).order("effective_from", { ascending: false }).limit(1).maybeSingle();
  return data ? { rate: Number(data.unit_rate), currency: String(data.currency) } : { rate: null, currency: null };
}

async function recoverUnknownSends(admin: SupabaseClient, connectedClubIds: string[]) {
  const stale = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data, error } = await admin.from("club_message_deliveries")
    .select("id,communication_id").eq("status", "sending").in("club_id", connectedClubIds).lt("attempt_started_at", stale).limit(100);
  if (error) fail("Não foi possível recuperar a fila de envio.", 500);
  for (const row of data ?? []) {
    await admin.from("club_message_deliveries").update({
      status: "failed", failure_code: "delivery_unknown",
      last_error: "O pedido não teve confirmação final. Não repetir automaticamente para evitar mensagens duplicadas.",
    }).eq("id", row.id).eq("status", "sending");
  }
}

async function finalizeCampaign(admin: SupabaseClient, campaign: Campaign) {
  const { data: rows, error } = await admin.from("club_message_deliveries").select("status")
    .eq("club_id", campaign.club_id).eq("communication_id", campaign.id);
  if (error) return;
  const statuses = (rows ?? []).map((row: { status: string }) => row.status);
  if (statuses.some((status: string) => ["pending", "sending"].includes(status))) return;
  const sent = statuses.filter((status: string) => ["sent", "delivered", "read"].includes(status)).length;
  const failed = statuses.filter((status: string) => status === "failed").length;
  const skipped = statuses.filter((status: string) => status === "skipped").length;
  const finalStatus = sent > 0 && failed === 0 ? "sent" : "failed";
  const errorText = failed ? `${failed} mensagem(ns) falharam; ${skipped} contacto(s) ignorados.`
    : sent === 0 ? "Nenhum destinatário tinha autorização e telefone válidos na altura do envio."
      : skipped ? `${skipped} contacto(s) ignorados por autorização, segmento ou telefone.` : null;
  await admin.from("club_communications").update({ status: finalStatus, sent_at: new Date().toISOString(), send_error: errorText })
    .eq("id", campaign.id).eq("status", "processing");
  if (campaign.automation_event_id) {
    await admin.from("club_whatsapp_automation_events").update({
      status: sent > 0 ? "sent" : skipped > 0 && failed === 0 ? "skipped" : "failed",
      skip_reason: errorText, processed_at: new Date().toISOString(),
    }).eq("id", campaign.automation_event_id);
  }
}

async function dispatch(admin: SupabaseClient) {
  const { data: settings, error: settingsError } = await admin.from("club_whatsapp_settings")
    .select("club_id").eq("connected", true);
  if (settingsError) fail("Não foi possível carregar os canais WhatsApp.", 500);
  const clubIds = (settings ?? []).map((row: { club_id: string }) => row.club_id);
  if (!clubIds.length) return { generated: 0, processed: 0, sent: 0, failed: 0 };
  const configs = new Map<string, PlatformConfig>();
  for (const clubId of clubIds) {
    const config = await platformConfig(admin, clubId);
    if (config?.access_token && config.phone_number_id && config.waba_id) configs.set(clubId, config);
  }
  const configuredClubIds = [...configs.keys()];
  if (!configuredClubIds.length) return { generated: 0, processed: 0, sent: 0, failed: 0 };
  await recoverUnknownSends(admin, configuredClubIds);
  const generated = await generateRecurringEvents(admin, configuredClubIds);
  const eventCount = await processAutomationEvents(admin, configuredClubIds);

  const now = new Date().toISOString();
  const { data: dueRows, error: campaignError } = await admin.from("club_communications")
    .select("id,club_id,title,body,status,send_type,audience_filter,audience_member_type,recipient_member_ids,active_only,template_id,template_revision,template_category,template_variables,scheduled_at,whatsapp_template_name,whatsapp_template_language,automation_event_id")
    .in("club_id", configuredClubIds).in("status", ["scheduled", "processing"]).lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true }).limit(25);
  if (campaignError) fail("Não foi possível carregar as campanhas agendadas.", 500);
  const campaigns = dueRows as Campaign[];
  const activeCampaigns: Campaign[] = [];
  for (const campaign of campaigns) {
    if (campaign.status === "scheduled") {
      const { data: claim, error } = await admin.from("club_communications")
        .update({ status: "processing", send_error: null }).eq("id", campaign.id).eq("status", "scheduled").select("id").maybeSingle();
      if (error || !claim) continue;
      const prepared = await prepareCampaign(admin, campaign);
      if (prepared.targeted === 0 || prepared.eligible === 0) {
        await finalizeCampaign(admin, { ...campaign, status: "processing" });
        continue;
      }
    } else {
      const { count, error } = await admin.from("club_message_deliveries").select("id", { count: "exact", head: true }).eq("communication_id", campaign.id);
      if (error) fail("Não foi possível retomar a fila desta campanha.", 500);
      if (!count) {
        const prepared = await prepareCampaign(admin, campaign);
        if (prepared.targeted === 0 || prepared.eligible === 0) { await finalizeCampaign(admin, campaign); continue; }
      }
    }
    activeCampaigns.push(campaign);
  }
  if (!activeCampaigns.length) return { generated, processed: eventCount, sent: 0, failed: 0 };
  const activeCampaignIds = activeCampaigns.map((campaign) => campaign.id);
  const { data: pending, error: pendingError } = await admin.from("club_message_deliveries")
    .select("id,club_id,communication_id,member_id,phone_e164,attempts,rendered_message,communication:club_communications!inner(id,club_id,title,body,template_id,template_revision,template_category,template_variables,whatsapp_template_name,whatsapp_template_language,audience_filter,audience_member_type,active_only,send_type,recipient_member_ids,automation_event_id),member:club_members!inner(id,club_id,full_name,member_number,member_type,phone,active,date_of_birth,membership_renewal_date,whatsapp_opt_in_at,whatsapp_opt_out_at,whatsapp_opt_in_source,whatsapp_opt_in_purpose)")
    .eq("status", "pending").in("communication_id", activeCampaignIds).order("created_at", { ascending: true }).limit(10);
  if (pendingError) fail("Não foi possível carregar os destinatários pendentes.", 500);
  let sentCount = 0;
  let failedCount = 0;
  const touched = new Map(activeCampaigns.map((campaign) => [campaign.id, campaign]));
  for (const raw of pending ?? []) {
    const item = raw as any;
    const communication = Array.isArray(item.communication) ? item.communication[0] : item.communication;
    const member = Array.isArray(item.member) ? item.member[0] : item.member;
    const campaign = touched.get(item.communication_id);
    const config = campaign ? configs.get(campaign.club_id) : null;
    if (!campaign || !config) continue;
    const { data: claimed, error: claimError } = await admin.from("club_message_deliveries")
      .update({ status: "sending", attempts: item.attempts + 1, attempt_started_at: new Date().toISOString(), last_error: null, failure_code: null })
      .eq("id", item.id).eq("status", "pending").select("id,attempts").maybeSingle();
    if (claimError || !claimed) continue;
    const currentPhone = normalizePhone(member.phone);
    if (!currentPhone || currentPhone !== item.phone_e164 || !member.active && communication.active_only || !hasCurrentConsent(member)) {
      await admin.from("club_message_deliveries").update({
        status: "skipped", last_error: "O telefone, consentimento ou estado do sócio mudou antes do envio.", attempt_started_at: null,
      }).eq("id", item.id);
      continue;
    }
    const finance = await getFinanceForMember(admin, campaign.club_id, member.id);
    const summary = finance.summaryByMember.get(member.id) ?? { balance: 0, overdueBalance: 0, hasDues: false, dueWithBalance: null, latestPayment: null };
    const staleSegment = segmentSkipReason(communication as Campaign, member as Member, summary);
    if (staleSegment) {
      await admin.from("club_message_deliveries").update({ status: "skipped", last_error: staleSegment, attempt_started_at: null }).eq("id", item.id);
      continue;
    }
    let template: Template;
    try {
      template = await loadCurrentTemplate(admin, communication as Campaign);
      if (template.status !== "approved" || (communication.template_id && template.revision !== communication.template_revision)) {
        throw new RequestError("O modelo foi alterado ou deixou de estar aprovado.", 400, "template_not_approved");
      }
      const keys = Array.isArray(communication.template_variables) && communication.template_variables.length
        ? communication.template_variables as string[] : templateVariables(communication.body);
      const values = templateValues(member as Member, summary);
      const content = renderMessage(communication.body, values);
      const idempotencyTag = String(item.id);
      const providerId = await sendMetaTemplate(config, currentPhone, template, keys, values, idempotencyTag);
      const rate = await estimateRate(admin, campaign.club_id, currentPhone, template.category);
      const { error: sentError } = await admin.from("club_message_deliveries").update({
        status: "sent", provider_message_id: providerId, sent_at: new Date().toISOString(),
        rendered_message: content, pricing_category: template.category,
        recipient_country_code: countryPrefix(currentPhone), estimated_cost: rate.rate, cost_currency: rate.currency,
        last_error: null, failure_code: null, attempt_started_at: null,
      }).eq("id", item.id).eq("status", "sending");
      if (sentError) {
        console.error("Meta accepted a message but delivery state could not be saved.", sentError.message);
        await admin.from("club_message_deliveries").update({ status: "failed", failure_code: "delivery_unknown", last_error: "A Meta aceitou o pedido, mas a aplicação não conseguiu guardar o identificador. Não repetir automaticamente.", attempt_started_at: null }).eq("id", item.id);
      } else sentCount += 1;
    } catch (error) {
      const requestError = error instanceof RequestError ? error : null;
      const unknown = requestError?.code === "delivery_unknown" || !requestError || (requestError.status >= 500 && requestError.code !== "template_not_approved");
      const message = safeProviderError(error);
      await admin.from("club_message_deliveries").update({
        status: "failed", failure_code: unknown ? "delivery_unknown" : `meta_${requestError?.code ?? "rejected"}`,
        last_error: message, attempt_started_at: null,
      }).eq("id", item.id).eq("status", "sending");
      failedCount += 1;
    }
  }
  for (const campaign of activeCampaigns) await finalizeCampaign(admin, campaign);
  return { generated, processed: eventCount, processed_messages: pending?.length ?? 0, sent: sentCount, failed: failedCount };
}

async function handleRetryDelivery(body: Record<string, unknown>, request: Request, admin: SupabaseClient) {
  const clubId = String(body.club_id ?? "");
  await currentProfileForAction(request, admin, clubId, "communications");
  const id = String(body.delivery_id ?? "");
  const { data: delivery, error } = await admin.from("club_message_deliveries")
    .select("id,status,failure_code,attempts,communication_id").eq("id", id).eq("club_id", clubId).maybeSingle();
  if (error || !delivery) fail("Não encontrei esta mensagem no histórico.", 404);
  if (delivery.status !== "failed" || delivery.failure_code === "delivery_unknown") fail("Este envio não pode ser repetido com segurança.");
  if (delivery.attempts >= 5) fail("A mensagem já atingiu o limite de tentativas.");
  const { error: updateError } = await admin.from("club_message_deliveries").update({
    status: "pending", failure_code: null, last_error: null, provider_message_id: null, attempt_started_at: null,
  }).eq("id", id).eq("status", "failed");
  if (updateError) fail("Não foi possível preparar o reenvio.", 500);
  await admin.from("club_communications").update({ status: "scheduled", scheduled_at: new Date().toISOString(), sent_at: null, send_error: null })
    .eq("id", delivery.communication_id).eq("club_id", clubId);
  return { success: true };
}

async function handleDispatch(request: Request, admin: SupabaseClient) {
  const { data, error } = await admin.rpc("read_whatsapp_automation_config");
  if (error) fail("A rotina de mensagens não está configurada.", 503);
  const config = (Array.isArray(data) ? data[0] : data) as { dispatch_secret: string | null } | null;
  const supplied = request.headers.get("x-automation-key") ?? "";
  if (!config?.dispatch_secret || !constantTimeEqual(supplied, config.dispatch_secret)) fail("Acesso não autorizado.", 401);
  return dispatch(admin);
}

Deno.serve(async (request: Request) => {
  const headers = corsHeaders(request.headers.get("origin"));
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (!supabaseUrl || !publishableKey || !secretKey) return jsonResponse({ error: "Serviço de mensagens indisponível." }, 503, headers);
  const admin = createAdminClient();
  try {
    if (request.method === "GET") return await webhookGet(request, admin, headers);
    if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405, headers);
    if (request.headers.has("x-hub-signature-256")) return await webhookPost(request, admin, headers);
    const bodyText = await request.text();
    if (bodyText.length > 64_000) fail("O pedido é demasiado grande.", 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(bodyText) as Record<string, unknown>; }
    catch { fail("O pedido não é válido."); }
    const action = String(body.action ?? "");
    if (action === "dispatch") return jsonResponse({ success: true, ...(await handleDispatch(request, admin)) }, 200, headers);
    if (action === "status") return jsonResponse(await handleStatus(request, admin, String(body.club_id ?? "")), 200, headers);
    if (action === "test_connection") return jsonResponse(await handleTestConnection(body, request, admin), 200, headers);
    if (action === "configure") return jsonResponse(await handleConfigure(body, request, admin), 200, headers);
    if (action === "submit_template") return jsonResponse(await handleSubmitTemplate(body, request, admin), 200, headers);
    if (action === "sync_templates") return jsonResponse(await handleSyncTemplates(body, request, admin), 200, headers);
    if (action === "test_message") return jsonResponse(await handleTestMessage(body, request, admin), 200, headers);
    if (action === "retry_delivery") return jsonResponse(await handleRetryDelivery(body, request, admin), 200, headers);
    fail("Operação WhatsApp desconhecida.");
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500;
    if (status >= 500) console.error("WhatsApp automation request failed.", safeProviderError(error));
    return jsonResponse({ error: safeProviderError(error) }, status, headers);
  }
});
