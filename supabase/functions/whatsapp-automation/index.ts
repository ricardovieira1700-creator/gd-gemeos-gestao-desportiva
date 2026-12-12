import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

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
const graphVersion = "v27.0";
const corsOrigins = new Set(["https://gd-gemeos.vercel.app", "http://localhost:5173", "http://127.0.0.1:5173"]);

type Body = {
  action?: unknown;
  access_token?: unknown;
  phone_number_id?: unknown;
};

type Member = {
  id: string;
  full_name: string;
  member_type: string;
  phone: string | null;
  team_season_id: string | null;
  active: boolean;
  whatsapp_opt_in_at: string | null;
  whatsapp_opt_out_at: string | null;
};

type Campaign = {
  id: string;
  club_id: string;
  title: string;
  body: string;
  audience_member_type: string | null;
  team_season_id: string | null;
  active_only: boolean;
  scheduled_at: string;
  whatsapp_template_name: string;
  whatsapp_template_language: string;
  status: string;
};

function corsHeaders(origin: string | null): Record<string, string> {
  const acceptedOrigin = origin && (corsOrigins.has(origin)
    || /^https:\/\/gd-gemeos-[a-z0-9-]+-gd-gemeos\.vercel\.app$/.test(origin))
    ? origin
    : "https://gd-gemeos.vercel.app";
  return {
    "Access-Control-Allow-Origin": acceptedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-automation-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function constantTimeEqual(left: string, right: string): boolean {
  if (!left || !right) return false;
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function normalizeWhatsAppPhone(value: string | null): string | null {
  if (!value) return null;
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("00")) digits = digits.replace(/^00/, "");
  if (digits.length === 9) digits = `351${digits}`;
  if (!/^\d{10,15}$/.test(digits)) return null;
  return `+${digits}`;
}

function hasCurrentWhatsAppConsent(member: Pick<Member, "whatsapp_opt_in_at" | "whatsapp_opt_out_at">): boolean {
  if (!member.whatsapp_opt_in_at) return false;
  if (!member.whatsapp_opt_out_at) return true;
  return new Date(member.whatsapp_opt_in_at).getTime() > new Date(member.whatsapp_opt_out_at).getTime();
}

function createAdminClient(): SupabaseClient {
  return createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function currentProfile(request: Request, admin: SupabaseClient) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization || !publishableKey) fail("Inicia sessão para continuar.", 401);
  const caller = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) fail("A sessão expirou. Inicia sessão novamente.", 401);
  const { data: profile, error } = await admin.from("profiles")
    .select("id, club_id, role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (error || !profile || profile.is_active !== true) fail("A conta não tem acesso ativo.", 403);
  return profile as { id: string; club_id: string; role: string; is_active: boolean };
}

async function automationConfig(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("read_whatsapp_automation_config");
  if (error) fail("Não foi possível ler a configuração segura do WhatsApp.", 500);
  return (Array.isArray(data) ? data[0] : data) as {
    access_token: string | null;
    phone_number_id: string | null;
    dispatch_secret: string | null;
  } | null;
}

function normalizedMember(member: Member, campaign: Campaign) {
  if (campaign.active_only && !member.active) return false;
  if (campaign.audience_member_type && member.member_type !== campaign.audience_member_type) return false;
  if (campaign.team_season_id && member.team_season_id !== campaign.team_season_id) return false;
  return true;
}

async function sendMetaTemplate(
  token: string,
  phoneNumberId: string,
  delivery: { phone_e164: string; member: { full_name: string }; campaign: Campaign },
) {
  const personalizedText = `Olá ${delivery.member.full_name}, ${delivery.campaign.title}: ${delivery.campaign.body}`;
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: delivery.phone_e164.replace(/\D/g, ""),
      type: "template",
      template: {
        name: delivery.campaign.whatsapp_template_name,
        language: { code: delivery.campaign.whatsapp_template_language },
        components: [{
          type: "body",
          parameters: [{ type: "text", text: personalizedText }],
        }],
      },
    }),
  });
  const result = await response.json().catch(() => ({})) as {
    messages?: { id?: string }[];
    error?: { message?: string; code?: number };
  };
  if (!response.ok || !result.messages?.[0]?.id) {
    const reason = result.error?.message ?? `WhatsApp respondeu HTTP ${response.status}.`;
    throw new Error(reason.slice(0, 500));
  }
  return result.messages[0].id;
}

async function prepareCampaign(admin: SupabaseClient, campaign: Campaign) {
  const { data: members, error } = await admin.from("club_members")
    .select("id, full_name, member_type, phone, team_season_id, active, whatsapp_opt_in_at, whatsapp_opt_out_at")
    .eq("club_id", campaign.club_id);
  if (error) fail("Não foi possível selecionar os destinatários.", 500);

  const recipients = ((members ?? []) as Member[]).filter((member) => normalizedMember(member, campaign));
  const rows = recipients.map((member) => {
    const phone = normalizeWhatsAppPhone(member.phone);
    const consented = hasCurrentWhatsAppConsent(member);
    const skipReason = !member.active && campaign.active_only
      ? "Sócio inativo."
      : !consented
        ? "Sem autorização ativa para WhatsApp."
        : !phone
          ? "Número de telefone inválido ou em falta."
          : null;
    return {
      club_id: campaign.club_id,
      communication_id: campaign.id,
      member_id: member.id,
      phone_e164: phone,
      status: skipReason ? "skipped" : "pending",
      last_error: skipReason,
    };
  });

  if (rows.length) {
    const { error: insertError } = await admin.from("club_message_deliveries")
      .upsert(rows, { onConflict: "communication_id,member_id", ignoreDuplicates: true });
    if (insertError) fail("Não foi possível preparar a fila de destinatários.", 500);
  }

  return { targeted: recipients.length, eligible: rows.filter((row) => row.status === "pending").length };
}

async function dispatch(admin: SupabaseClient, config: NonNullable<Awaited<ReturnType<typeof automationConfig>>>) {
  if (!config.access_token || !config.phone_number_id) fail("A integração WhatsApp ainda não está configurada.", 503);
  const now = new Date().toISOString();
  const { data: dueCampaigns, error: campaignsError } = await admin.from("club_communications")
    .select("id, club_id, title, body, audience_member_type, team_season_id, active_only, scheduled_at, whatsapp_template_name, whatsapp_template_language, status")
    .in("status", ["scheduled", "processing"])
    .lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .limit(10);
  if (campaignsError) fail("Não foi possível carregar as campanhas agendadas.", 500);

  const campaigns: Campaign[] = [];
  for (const raw of dueCampaigns ?? []) {
    const campaign = raw as Campaign;
    if (campaign.status === "scheduled") {
      const { data: claim, error: claimError } = await admin.from("club_communications")
        .update({ status: "processing", send_error: null })
        .eq("id", campaign.id)
        .eq("status", "scheduled")
        .select("id")
        .maybeSingle();
      if (claimError) fail("Não foi possível iniciar a campanha.", 500);
      if (!claim) continue;
      const prepared = await prepareCampaign(admin, campaign);
      if (prepared.targeted === 0 || prepared.eligible === 0) {
        const errorMessage = prepared.targeted === 0
          ? "O segmento não contém sócios."
          : "Nenhum destinatário tem telefone válido e autorização ativa para WhatsApp.";
        await admin.from("club_communications")
          .update({ status: "failed", send_error: errorMessage })
          .eq("id", campaign.id);
        continue;
      }
    } else {
      const { count, error: deliveryCountError } = await admin.from("club_message_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("communication_id", campaign.id);
      if (deliveryCountError) fail("Não foi possível retomar a campanha.", 500);
      if (!count) {
        const prepared = await prepareCampaign(admin, campaign);
        if (prepared.targeted === 0 || prepared.eligible === 0) {
          const errorMessage = prepared.targeted === 0
            ? "O segmento não contém sócios."
            : "Nenhum destinatário tem telefone válido e autorização ativa para WhatsApp.";
          await admin.from("club_communications")
            .update({ status: "failed", send_error: errorMessage })
            .eq("id", campaign.id);
          continue;
        }
      }
    }
    campaigns.push(campaign);
  }

  const campaignIds = campaigns.map((campaign) => campaign.id);
  if (!campaignIds.length) return { processed: 0, sent: 0, failed: 0 };

  const { data: pending, error: pendingError } = await admin.from("club_message_deliveries")
    .select("id, communication_id, member_id, phone_e164, attempts, communication:club_communications!inner(id, club_id, title, body, whatsapp_template_name, whatsapp_template_language), member:club_members!inner(id, full_name, phone, active, whatsapp_opt_in_at, whatsapp_opt_out_at)")
    .eq("status", "pending")
    .in("communication_id", campaignIds)
    .order("created_at", { ascending: true })
    .limit(10);
  if (pendingError) fail("Não foi possível carregar os destinatários pendentes.", 500);

  let sent = 0;
  let failed = 0;
  for (const raw of pending ?? []) {
    const item = raw as any;
    const campaign = Array.isArray(item.communication) ? item.communication[0] : item.communication;
    const member = Array.isArray(item.member) ? item.member[0] : item.member;
    const { data: claimed, error: updateError } = await admin.from("club_message_deliveries")
      .update({ status: "sending", attempts: item.attempts + 1, last_error: null })
      .eq("id", item.id)
      .eq("status", "pending")
      .select("id, attempts")
      .maybeSingle();
    if (updateError || !claimed) continue;

    const currentPhone = normalizeWhatsAppPhone(member.phone);
    if (!member.active || !hasCurrentWhatsAppConsent(member) || !currentPhone || currentPhone !== item.phone_e164) {
      await admin.from("club_message_deliveries")
        .update({ status: "skipped", last_error: "O contacto ou a autorização mudou antes do envio." })
        .eq("id", item.id);
      continue;
    }

    try {
      const providerId = await sendMetaTemplate(config.access_token, config.phone_number_id, {
        phone_e164: currentPhone,
        member: { full_name: member.full_name },
        campaign,
      });
      const { error: sentError } = await admin.from("club_message_deliveries")
        .update({ status: "sent", provider_message_id: providerId, sent_at: new Date().toISOString(), last_error: null })
        .eq("id", item.id);
      if (sentError) throw new Error("Mensagem enviada, mas o registo de entrega não foi atualizado.");
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha no envio.";
      const nextStatus = claimed.attempts >= 3 ? "failed" : "pending";
      await admin.from("club_message_deliveries")
        .update({ status: nextStatus, last_error: message.slice(0, 500) })
        .eq("id", item.id);
      if (nextStatus === "failed") failed += 1;
    }
  }

  for (const campaign of campaigns) {
    const { data: statuses, error: statusesError } = await admin.from("club_message_deliveries")
      .select("status")
      .eq("communication_id", campaign.id);
    if (statusesError) continue;
    const values = (statuses ?? []).map((item: { status: string }) => item.status);
    const stillWorking = values.some((status: string) => status === "pending" || status === "sending");
    if (stillWorking) continue;
    const sentCount = values.filter((status: string) => status === "sent").length;
    const failedCount = values.filter((status: string) => status === "failed").length;
    const skippedCount = values.filter((status: string) => status === "skipped").length;
    const status = sentCount > 0 && failedCount === 0 ? "sent" : "failed";
    const sendError = failedCount > 0
      ? `${failedCount} envio(s) falharam; ${skippedCount} contacto(s) ignorados.`
      : sentCount === 0
        ? "Não foi possível enviar a nenhum destinatário elegível."
        : skippedCount > 0 ? `${skippedCount} contacto(s) ignorados sem autorização ou telefone válido.` : null;
    await admin.from("club_communications")
      .update({ status, sent_at: new Date().toISOString(), send_error: sendError })
      .eq("id", campaign.id)
      .eq("status", "processing");
  }

  return { processed: pending?.length ?? 0, sent, failed };
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405, headers);
  if (!supabaseUrl || !publishableKey || !secretKey) {
    return jsonResponse({ error: "Serviço de mensagens automáticas indisponível." }, 503, headers);
  }

  try {
    const bodyText = await request.text();
    if (bodyText.length > 64_000) fail("O pedido é demasiado grande.", 413);
    let body: Body;
    try { body = JSON.parse(bodyText) as Body; } catch { fail("O pedido não é válido."); }
    const admin = createAdminClient();

    if (body.action === "status") {
      const profile = await currentProfile(request, admin);
      if (!["admin", "secretary"].includes(profile.role)) fail("Sem permissão para consultar esta área.", 403);
      const { data, error } = await admin.rpc("whatsapp_automation_is_configured");
      if (error) fail("Não foi possível verificar a configuração do WhatsApp.", 500);
      return jsonResponse({ configured: Boolean(data) }, 200, headers);
    }

    if (body.action === "configure") {
      const profile = await currentProfile(request, admin);
      if (profile.role !== "admin") fail("Só a direção pode configurar a integração WhatsApp.", 403);
      const token = typeof body.access_token === "string" ? body.access_token.trim() : "";
      const phoneId = typeof body.phone_number_id === "string" ? body.phone_number_id.trim() : "";
      if (token.length < 20 || token.length > 5000 || !/^\d{5,30}$/.test(phoneId)) {
        fail("Indica um token e um ID de número válidos.");
      }
      const randomBytes = new Uint8Array(32);
      crypto.getRandomValues(randomBytes);
      const dispatchSecret = Array.from(randomBytes, (value) => value.toString(16).padStart(2, "0")).join("");
      const { error } = await admin.rpc("configure_whatsapp_automation", {
        p_access_token: token,
        p_phone_number_id: phoneId,
        p_project_url: supabaseUrl,
        p_publishable_key: publishableKey,
        p_dispatch_secret: dispatchSecret,
      });
      if (error) {
        console.error("WhatsApp configuration could not be stored in Vault.", error.message);
        fail("Não foi possível guardar a configuração segura do WhatsApp.", 500);
      }
      return jsonResponse({ success: true, configured: true }, 200, headers);
    }

    if (body.action === "dispatch") {
      const config = await automationConfig(admin);
      const suppliedSecret = request.headers.get("x-automation-key") ?? "";
      if (!config?.dispatch_secret || !constantTimeEqual(suppliedSecret, config.dispatch_secret)) {
        fail("Acesso não autorizado.", 401);
      }
      const result = await dispatch(admin, config);
      return jsonResponse({ success: true, ...result }, 200, headers);
    }

    fail("Operação desconhecida.");
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status) || 400
      : 500;
    if (status >= 500) console.error("WhatsApp automation request failed.", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Não foi possível concluir o pedido." }, status, headers);
  }
});

