import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Execute the actual handler without contacting Auth or sending email.
let sequence = 0;
async function loadHandler(adapter) {
  let handler;
  globalThis.Deno = {
    env: { get: key => ({
      ...globalThis.__staffTestEnv,
      SUPABASE_URL: "https://db.example.test",
      SUPABASE_ANON_KEY: "public-test",
      SUPABASE_SERVICE_ROLE_KEY: "private-test",
      APP_SITE_URL: "https://club.example.test",
    })[key] },
    serve: fn => { handler = fn; },
  };
  globalThis.__staffAdapter = adapter;
  const result = await build({
    entryPoints: ["supabase/functions/manage-club-users/index.ts"], bundle: true,
    write: false, format: "esm", platform: "node",
    plugins: [{ name: "no-network", setup(builder) {
      builder.onResolve({ filter: /^npm:/ }, () => ({ path: "stub", namespace: "stub" }));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export const createClient = (...args) => globalThis.__staffAdapter(...args);", loader: "js",
      }));
    } }],
  });
  const code = Buffer.from(result.outputFiles[0].contents).toString("base64");
  await import("data:text/javascript;base64," + code + "#" + ++sequence);
  return handler;
}
const club = "11111111-1111-4111-8111-111111111111";
const request = (body, auth = true) => new Request("https://edge.example.test", {
  method: "POST",
  headers: { "content-type": "application/json", ...(auth ? { authorization: "Bearer demo" } : {}) },
  body: JSON.stringify(body),
});

test("gestão de contas recusa pedidos sem sessão ou com clube inválido", async () => {
  let clients = 0;
  const handler = await loadHandler(() => { clients++; throw Error("unexpected"); });
  assert.equal((await handler(request({ action: "list", club_id: club }, false))).status, 401);
  assert.equal((await handler(request({ action: "list", club_id: "bad" }))).status, 400);
  assert.equal(clients, 0);
});

test("gestão de contas recusa utilizador não administrador antes de criar conta", async () => {
  let invited = false;
  const handler = await loadHandler((_url, _key, options) => options.global
    ? { auth: { getUser: async () => ({ data: { user: { id: "coach" } } }) } }
    : { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: { id: "coach", club_id: club, role: "coach", is_active: true }
    }) }) }) }), auth: { admin: { inviteUserByEmail: async () => { invited = true; } } } });
  assert.equal((await handler(request({ action: "invite", club_id: club, full_name: "Teste",
    email: "test@example.test", role: "coach", team_season_ids: [] }))).status, 403);
  assert.equal(invited, false);
});

const target = "22222222-2222-4222-8222-222222222222";
function staffAdapter({ active = true, actorClub = club, failLink = false, confirmed = true, smtp = false } = {}) {
  const calls = [];
  const adapter = (_url, _key, options) => {
    if (options.global) return { auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } };
    return {
      from: table => ({ select: () => ({ eq: (field, value) => ({
        eq: () => ({ maybeSingle: async () => ({ data: { id: target, club_id: club, full_name: "Teste", is_active: active } }) }),
        maybeSingle: async () => ({ data: { id: "actor", club_id: actorClub, role: "admin", is_active: true } }),
      }) }) }),
      auth: { resetPasswordForEmail: async (...args) => {
        calls.push(["reset", ...args]);
        return { error: smtp ? null : { message: "SMTP unavailable" } };
      }, admin: {
        inviteUserByEmail: async (...args) => {
          calls.push(["invite", ...args]);
          return { error: smtp ? null : { message: "SMTP unavailable" } };
        },
        getUserById: async () => ({ data: { user: { id: target, email: "test@example.test", email_confirmed_at: confirmed ? "2026-01-01" : null } } }),
        generateLink: async args => {
          calls.push(args);
          return failLink ? { error: { message: "failed" } } :
            { data: { user: { id: target }, properties: { hashed_token: "synthetic-token" } } };
        },
      } },
    };
  };
  return { adapter, calls };
}

test("ligação de acesso aponta para a aplicação com token direto", async () => {
  const { adapter, calls } = staffAdapter();
  const handler = await loadHandler(adapter);
  const response = await handler(request({ action: "create_access_link", club_id: club, target_user_id: target }));
  assert.equal(response.status, 200);
  const link = new URL((await response.json()).link);
  assert.equal(link.origin, "https://club.example.test");
  assert.equal(link.searchParams.get("type"), "recovery");
  assert.equal(link.searchParams.get("token_hash"), "synthetic-token");
  assert.deepEqual(calls, [{ type: "recovery", email: "test@example.test" }]);
});

test("conta por ativar recebe convite em vez de recuperação", async () => {
  const { adapter, calls } = staffAdapter({ confirmed: false });
  const handler = await loadHandler(adapter);
  for (const action of ["create_access_link", "send_password_reset"]) {
    const response = await handler(request({ action, club_id: club, target_user_id: target }));
    assert.equal(response.status, 200);
    assert.equal(new URL((await response.json()).link).searchParams.get("type"), "invite");
  }
  assert.equal(calls.filter(call => call[0] === "invite").length, 1);
});

test("Supabase envia automaticamente quando o servidor de email aceita", async () => {
  for (const confirmed of [false, true]) {
    const { adapter, calls } = staffAdapter({ confirmed, smtp: true });
    const handler = await loadHandler(adapter);
    const response = await handler(request({ action: "send_password_reset", club_id: club, target_user_id: target }));
    const body = await response.json();
    assert.equal(body.email_sent, true);
    assert.equal(body.link, undefined);
    assert.ok(calls.some(call => call[0] === (confirmed ? "reset" : "invite")));
  }
});

test("envio automático usa o serviço configurado e não devolve a ligação", async () => {
  const { adapter } = staffAdapter();
  const originalFetch = globalThis.fetch;
  globalThis.__staffTestEnv = { RESEND_API_KEY: "test-key", AUTH_EMAIL_FROM: "club@example.test" };
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return new Response("{}", { status: 200 });
  };
  try {
    const handler = await loadHandler(adapter);
    const response = await handler(request({ action: "send_password_reset", club_id: club, target_user_id: target }));
    const body = await response.json();
    assert.equal(body.email_sent, true);
    assert.equal(body.link, undefined);
    assert.equal(sent.url, "https://api.resend.com/emails");
    assert.deepEqual(sent.body.to, ["test@example.test"]);
    assert.match(sent.body.text, /token_hash=synthetic-token/);
  } finally { globalThis.fetch = originalFetch; delete globalThis.__staffTestEnv; }
});

test("falha no envio disponibiliza ligação manual sem afirmar entrega", async () => {
  const { adapter } = staffAdapter();
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  globalThis.__staffTestEnv = { RESEND_API_KEY: "test-key", AUTH_EMAIL_FROM: "club@example.test" };
  globalThis.fetch = async () => new Response("{}", { status: 403 });
  console.error = () => {};
  try {
    const handler = await loadHandler(adapter);
    const response = await handler(request({ action: "send_password_reset", club_id: club, target_user_id: target }));
    const body = await response.json();
    assert.equal(body.email_sent, false);
    assert.equal(new URL(body.link).searchParams.get("type"), "recovery");
  } finally { globalThis.fetch = originalFetch; console.error = originalError; delete globalThis.__staffTestEnv; }
});

test("ligação não é gerada para conta desativada ou direção de outro clube", async () => {
  for (const options of [{ active: false }, { actorClub: "other-club" }]) {
    const { adapter, calls } = staffAdapter(options);
    const handler = await loadHandler(adapter);
    const response = await handler(request({ action: "create_access_link", club_id: club, target_user_id: target }));
    assert.ok([400, 403].includes(response.status));
    assert.deepEqual(calls, []);
  }
});

test("falha do fornecedor não devolve uma ligação inválida", async () => {
  const { adapter } = staffAdapter({ failLink: true });
  const handler = await loadHandler(adapter);
  const originalError = console.error;
  console.error = () => {};
  let response;
  try { response = await handler(request({ action: "create_access_link", club_id: club, target_user_id: target })); }
  finally { console.error = originalError; }
  assert.equal(response.status, 502);
  assert.equal((await response.json()).link, undefined);
});

function inviteAdapter({ existing = false, profileFailure = false, teamFailure = false, linkFailure = false } = {}) {
  const calls = [];
  const adapter = (_url, _key, options) => {
    if (options.global) return { auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } };
    return {
      from: table => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: { id: "actor", club_id: club, role: "admin", is_active: true }
        }) }), in: () => ({ eq: async () => ({ data: [{ id: target }] }) }) }),
        insert: async value => {
          calls.push(["insert", table, value]);
          return { error: (table === "profiles" && profileFailure) || (table === "team_assignments" && teamFailure) ? { message: "test" } : null };
        },
        delete: () => ({ eq: async (_field, id) => { calls.push(["delete", table, id]); return {}; } }),
      }),
      auth: { admin: {
        inviteUserByEmail: async () => ({ error: { message: "SMTP unavailable" } }),
        listUsers: async () => ({ data: { users: existing ? [{ email: "test@example.test" }] : [] } }),
        createUser: async args => {
          calls.push(["create", args]);
          return existing ? { data: { user: null }, error: { message: "User already registered" } } :
            { data: { user: { id: target } } };
        },
        generateLink: async args => {
          calls.push(["generate", args]);
          if (linkFailure) return { data: null, error: { message: "test" } };
          return { data: { user: { id: target }, properties: { hashed_token: "synthetic-token" } } };
        },
        deleteUser: async id => { calls.push(["deleteUser", id]); return {}; },
      } },
    };
  };
  return { adapter, calls };
}
const invite = () => request({ action: "invite", club_id: club, full_name: "Teste",
  email: " Test@Example.Test ", role: "coach", team_season_ids: [target] });

test("convite gera ligação direta e atribui equipa validada", async () => {
  const { adapter, calls } = inviteAdapter();
  const handler = await loadHandler(adapter);
  const response = await handler(invite());
  assert.equal(response.status, 200);
  const body = await response.json();
  const link = new URL(body.link);
  assert.equal(link.origin, "https://club.example.test");
  assert.equal(link.searchParams.get("type"), "invite");
  assert.equal(link.searchParams.get("token_hash"), "synthetic-token");
  assert.equal(calls[0][1].email, "test@example.test");
  assert.ok(calls.some(([kind, table, value]) => kind === "insert" && table === "team_assignments" &&
    value[0].profile_id === target && value[0].team_season_id === target));
  assert.equal(calls.at(-1)[0], "generate");
});

test("email existente não gera novo convite nem altera conta", async () => {
  const { adapter, calls } = inviteAdapter({ existing: true });
  const handler = await loadHandler(adapter);
  assert.equal((await handler(invite())).status, 409);
  assert.deepEqual(calls.map(([kind]) => kind), ["create"]);
});

test("falhas de perfil, equipa ou convite removem conta Auth criada", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    for (const options of [{ profileFailure: true }, { teamFailure: true }, { linkFailure: true }]) {
      const { adapter, calls } = inviteAdapter(options);
      const handler = await loadHandler(adapter);
      const response = await handler(invite());
      assert.ok([400, 500, 502].includes(response.status));
      assert.ok(calls.some(([kind, id]) => kind === "deleteUser" && id === target));
      assert.equal((await response.json()).link, undefined);
    }
  } finally { console.error = originalError; }
});
