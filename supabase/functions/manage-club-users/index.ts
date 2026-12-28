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
const siteUrl = (Deno.env.get("APP_SITE_URL") || "https://gd-gemeos.vercel.app").replace(/\/$/, "");
const corsOrigins = new Set(["https://gd-gemeos.vercel.app", "http://localhost:5173", "http://127.0.0.1:5173"]);
const staffRoles = new Set([
  "admin", "secretary", "fiscal", "coordinator", "coach", "health_staff", "wellbeing_staff",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const acceptedOrigin = origin && (corsOrigins.has(origin)
    || /^https:\/\/gd-gemeos-[a-z0-9-]+-gd-gemeos\.vercel\.app$/.test(origin))
    ? origin
    : "https://gd-gemeos.vercel.app";
  return {
    "Access-Control-Allow-Origin": acceptedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

function passwordLink(tokenHash: string, type: "invite" | "recovery"): string {
  const link = new URL(`${siteUrl}/`);
  link.searchParams.set("token_hash", tokenHash);
  link.searchParams.set("type", type);
  return link.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

async function sendAccessEmail(email: string, name: string, link: string, type: "invite" | "recovery"): Promise<boolean> {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("AUTH_EMAIL_FROM")?.trim();
  if (!apiKey || !from) return false;
  const title = type === "invite" ? "Ativa a tua conta" : "Redefine a tua palavra-passe";
  const safeName = escapeHtml(name);
  const safeLink = escapeHtml(link);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: [email], subject: `${title} · GD Gémeos`,
        text: `Olá, ${name}!\n\n${title} na aplicação do GD Gémeos através desta ligação pessoal:\n${link}\n\nSe não esperavas esta mensagem, podes ignorá-la.`,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#202124"><h2>GD Gémeos</h2><p>Olá, ${safeName}!</p><p>${title} na aplicação do clube.</p><p><a style="display:inline-block;background:#222;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none" href="${safeLink}">${title}</a></p><p>Esta ligação é pessoal e só pode ser usada uma vez. Se não esperavas esta mensagem, podes ignorá-la.</p></div>`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) console.error("Access email provider rejected the request.", response.status);
    return response.ok;
  } catch {
    console.error("Access email provider could not be reached.");
    return false;
  }
}

// Supabase Auth can also send using the project's configured SMTP service.
// Its built-in sender has recipient and rate restrictions.
async function sendWithSupabase(admin: SupabaseClient, email: string, type: "invite" | "recovery"): Promise<boolean> {
  try {
    if (type === "invite") {
      const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${siteUrl}/` });
      return !error;
    }
    const sender = createClient(supabaseUrl, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error } = await sender.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl}/` });
    return !error;
  } catch {
    return false;
  }
}

async function deliverAccess(admin: SupabaseClient, userId: string, email: string, name: string, token: string, type: "invite" | "recovery") {
  const link = passwordLink(token, type);
  if (Deno.env.get("RESEND_API_KEY")?.trim() && Deno.env.get("AUTH_EMAIL_FROM")?.trim()) {
    const emailSent = await sendAccessEmail(email, name, link, type);
    return { email_sent: emailSent, ...(!emailSent ? { link } : {}) };
  }
  if (await sendWithSupabase(admin, email, type)) return { email_sent: true };
  // Auth may have rotated the token even if delivery failed. Generate a fresh
  // link before offering the manual fallback.
  const { data, error } = await admin.auth.admin.generateLink({ type, email });
  if (error || !data?.properties?.hashed_token || data.user?.id !== userId) fail("Não foi possível gerar uma nova ligação de acesso.", 502);
  return { email_sent: false, link: passwordLink(data.properties.hashed_token, type) };
}

type Body = {
  action?: unknown;
  club_id?: unknown;
  target_user_id?: unknown;
  full_name?: unknown;
  email?: unknown;
  role?: unknown;
  team_season_ids?: unknown;
  is_active?: unknown;
};

function validRole(value: unknown): value is string {
  return typeof value === "string" && staffRoles.has(value);
}

function validTeamIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20 || !value.every(isUuid)) {
    fail("A lista de equipas não é válida.");
  }
  return [...new Set(value)];
}

async function getTargetUser(admin: SupabaseClient, clubId: string, targetId: string) {
  const { data: target, error } = await admin.from("profiles")
    .select("id, club_id, full_name, role, login_code, is_active")
    .eq("id", targetId).eq("club_id", clubId).maybeSingle();
  if (error || !target) fail("A conta não pertence a este clube.", 404);
  return target;
}

Deno.serve(async (request: Request) => {
  const headers = corsHeaders(request.headers.get("origin"));
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405, headers);
  if (!supabaseUrl || !publishableKey || !secretKey) {
    console.error("User management function is missing Supabase environment variables.");
    return jsonResponse({ error: "Serviço de gestão de contas indisponível." }, 503, headers);
  }

  try {
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token || token === authorization) fail("Inicia sessão para continuar.", 401);

    const bodyText = await request.text();
    if (bodyText.length > 64_000) fail("O pedido é demasiado grande.", 413);
    let body: Body;
    try { body = JSON.parse(bodyText) as Body; } catch { fail("O pedido não é válido."); }
    if (!isUuid(body.club_id)) fail("O clube não é válido.");
    const clubId = body.club_id;

    const caller = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const admin = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerData, error: callerError } = await caller.auth.getUser();
    if (callerError || !callerData.user) fail("A sessão expirou. Inicia sessão novamente.", 401);

    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("id, club_id, role, is_active")
      .eq("id", callerData.user.id).maybeSingle();
    if (actorError || !actor || actor.club_id !== clubId || actor.role !== "admin" || actor.is_active !== true) {
      fail("Só uma conta ativa da direção pode gerir utilizadores.", 403);
    }

    if (body.action === "list") {
      const { data: profiles, error: profilesError } = await admin.from("profiles")
        .select("id, full_name, role, login_code, is_active")
        .eq("club_id", clubId).order("full_name");
      if (profilesError) fail("Não foi possível carregar as contas.", 500);
      const profileRows = profiles ?? [];
      const userIds = profileRows.map((profile) => profile.id);
      const { data: assignments, error: assignmentsError } = userIds.length
        ? await admin.from("team_assignments").select("profile_id, team_season_id").in("profile_id", userIds)
        : { data: [], error: null };
      if (assignmentsError) fail("Não foi possível carregar as equipas atribuídas.", 500);
      const users = await Promise.all(profileRows.map(async (profile) => {
        const [{ data: authData }, teamRows] = await Promise.all([
          admin.auth.admin.getUserById(profile.id),
          Promise.resolve((assignments ?? []).filter((item) => item.profile_id === profile.id)),
        ]);
        return {
          ...profile,
          email: authData.user?.email ?? "",
          last_sign_in_at: authData.user?.last_sign_in_at ?? null,
          team_season_ids: teamRows.map((item) => item.team_season_id),
        };
      }));
      return jsonResponse({ users }, 200, headers);
    }

    if (body.action === "invite") {
      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const email = normalizeEmail(body.email);
      const role = body.role;
      const teamSeasonIds = validTeamIds(body.team_season_ids);
      if (!fullName || fullName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !validRole(role)) {
        fail("Indica um nome, email e função válidos.");
      }
      if (!new Set(["coach", "coordinator"]).has(role) && teamSeasonIds.length > 0) {
        fail("Só treinadores e coordenadores podem ser associados a equipas.");
      }
      if (teamSeasonIds.length > 0) {
        const { data: teams, error: teamsError } = await admin.from("team_seasons")
          .select("id, teams!inner(club_id)").in("id", teamSeasonIds).eq("teams.club_id", clubId);
        if (teamsError || teams?.length !== teamSeasonIds.length) {
          fail("Uma ou mais equipas não pertencem a este clube.");
        }
      }
      // Creating the Auth user first lets Auth enforce email uniqueness. Only
      // this newly created user may be removed if a subsequent step fails.
      const { data: created, error: createError } = await admin.auth.admin.createUser({ email, email_confirm: false });
      if (createError || !created.user) {
        console.error("Auth user creation failed.", createError?.message);
        fail("Não foi possível criar a conta. Confirma se este email já tem conta.", 409);
      }
      const userId = created.user.id;
      const { error: profileError } = await admin.from("profiles").insert({
        id: userId, club_id: clubId, full_name: fullName, role, is_active: true,
      });
      if (profileError) {
        await admin.auth.admin.deleteUser(userId);
        console.error("Invited user profile could not be created.", profileError.message);
        fail("O convite foi preparado mas não foi possível criar o perfil. Tenta novamente.", 500);
      }
      if (teamSeasonIds.length > 0) {
        const { error: assignmentError } = await admin.from("team_assignments").insert(
          teamSeasonIds.map((team_season_id) => ({ profile_id: userId, team_season_id })),
        );
        if (assignmentError) {
          await admin.from("profiles").delete().eq("id", userId);
          await admin.auth.admin.deleteUser(userId);
          console.error("Invited user team assignments could not be created.", assignmentError.message);
          fail("Uma das equipas selecionadas não pertence ao clube. O convite foi cancelado.");
        }
      }
      // The app URL is safe to preview. Verification happens only after the
      // recipient explicitly confirms in the app.
      const { data: inviteData, error: inviteError } = await admin.auth.admin.generateLink({
        type: "invite", email, options: { redirectTo: `${siteUrl}/` },
      });
      if (inviteError || inviteData.user?.id !== userId || !inviteData.properties?.hashed_token) {
        await admin.from("profiles").delete().eq("id", userId);
        await admin.auth.admin.deleteUser(userId);
        console.error("Invitation link could not be generated.", inviteError?.message);
        fail("Não foi possível gerar o convite. Tenta novamente.", 502);
      }
      const delivery = await deliverAccess(admin, userId, email, fullName, inviteData.properties.hashed_token, "invite");
      return jsonResponse({ success: true, ...delivery }, 200, headers);
    }

    if (body.action === "update" || body.action === "set_active") {
      if (!isUuid(body.target_user_id)) fail("A conta selecionada não é válida.");
      const target = await getTargetUser(admin, clubId, body.target_user_id);
      const { data: currentAssignments, error: currentAssignmentError } = await admin.from("team_assignments")
        .select("team_season_id").eq("profile_id", target.id);
      if (currentAssignmentError) fail("Não foi possível ler as equipas atribuídas.", 500);
      const isActive = body.action === "set_active" ? body.is_active : target.is_active;
      if (typeof isActive !== "boolean") fail("O estado da conta não é válido.");
      const fullName = body.action === "set_active"
        ? target.full_name
        : typeof body.full_name === "string" ? body.full_name.trim() : "";
      const role = body.action === "set_active" ? target.role : body.role;
      const teamSeasonIds = body.action === "set_active"
        ? (currentAssignments ?? []).map((item) => item.team_season_id)
        : validTeamIds(body.team_season_ids);
      if (!fullName || fullName.length > 120 || !validRole(role)) fail("Indica um nome e uma função válidos.");
      const { data: currentAuthData, error: currentAuthError } = await admin.auth.admin.getUserById(target.id);
      const currentEmail = currentAuthData.user?.email ?? "";
      if (currentAuthError || !currentEmail) fail("Não foi possível localizar o email da conta.", 404);
      const requestedEmail = body.action === "set_active" ? currentEmail : normalizeEmail(body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedEmail) || requestedEmail.length > 254) fail("Indica um email válido.");

      const { error: updateError } = await admin.rpc("update_staff_membership", {
        p_club_id: clubId,
        p_target_user_id: target.id,
        p_actor_id: actor.id,
        p_full_name: fullName,
        p_role: role,
        p_is_active: isActive,
        p_team_season_ids: teamSeasonIds,
      });
      if (updateError) {
        console.error("Staff profile update rejected.", updateError.message);
        fail(updateError.message, 400);
      }

      const { error: authBanError } = await admin.auth.admin.updateUserById(target.id, {
        ban_duration: isActive ? "none" : "876000h",
      });
      let warning = "";
      if (authBanError) {
        console.error("Auth ban state update failed after profile policy update.", authBanError.message);
        warning = "As permissões na base de dados foram atualizadas, mas o bloqueio de novas sessões não foi confirmado.";
      }
      if (requestedEmail !== currentEmail) {
        const { error: emailUpdateError } = await admin.auth.admin.updateUserById(target.id, {
          email: requestedEmail,
          email_confirm: false,
        });
        if (emailUpdateError) {
          console.error("Auth email change failed after profile update.", emailUpdateError.message);
          warning = "A função e as equipas foram atualizadas, mas não foi possível mudar o email. Mantém-se o email anterior.";
        } else {
          warning = "A função e as equipas foram atualizadas. O novo email aguarda confirmação da pessoa.";
        }
      }
      return jsonResponse({ success: true, ...(warning ? { warning } : {}) }, 200, headers);
    }

    if (body.action === "create_access_link") {
      if (!isUuid(body.target_user_id)) fail("A conta selecionada não é válida.");
      const target = await getTargetUser(admin, clubId, body.target_user_id);
      if (!target.is_active) fail("Reativa a conta antes de gerar a ligação.");
      const { data: authData, error: authError } = await admin.auth.admin.getUserById(target.id);
      const email = authData.user?.email;
      if (authError || !email) fail("Não foi possível localizar o email da conta.", 404);
      const linkType = authData.user?.email_confirmed_at ? "recovery" : "invite";
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({ type: linkType, email });
      if (linkError || !linkData?.properties?.hashed_token || linkData.user?.id !== target.id) {
        fail("Não foi possível gerar a ligação de acesso. Tenta novamente.", 502);
      }
      return jsonResponse({ link: passwordLink(linkData.properties.hashed_token, linkType) }, 200, headers);
    }

    if (body.action === "send_password_reset") {
      if (!isUuid(body.target_user_id)) fail("A conta selecionada não é válida.");
      const target = await getTargetUser(admin, clubId, body.target_user_id);
      if (!target.is_active) fail("Reativa a conta antes de pedir a redefinição da palavra-passe.");
      const { data: authData, error: authError } = await admin.auth.admin.getUserById(target.id);
      const email = authData.user?.email;
      if (authError || !email) fail("Não foi possível localizar o email da conta.", 404);
      const linkType = authData.user?.email_confirmed_at ? "recovery" : "invite";
      const { data: linkData, error: resetError } = await admin.auth.admin.generateLink({ type: linkType, email });
      if (resetError || !linkData?.properties?.hashed_token || linkData.user?.id !== target.id) {
        console.error("Password recovery link could not be generated.", resetError?.message);
        fail("Não foi possível gerar a ligação de recuperação.", 502);
      }
      const delivery = await deliverAccess(admin, target.id, email, target.full_name, linkData.properties.hashed_token, linkType);
      return jsonResponse({ success: true, ...delivery }, 200, headers);
    }

    fail("Operação desconhecida.");
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status) || 400
      : 500;
    if (status >= 500) console.error("User management request failed.", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Não foi possível concluir o pedido." }, status, headers);
  }
});
