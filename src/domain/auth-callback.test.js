import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// Run the actual callback module against a synthetic browser and Auth client.
let moduleNumber = 0;
async function loadCallback(href) {
  const replacements = [];
  globalThis.window = {
    location: { href },
    history: { replaceState: (_state, _title, url) => replacements.push(url) },
  };
  const result = await build({
    entryPoints: ["src/lib/supabase.ts"], bundle: true, write: false,
    format: "esm", platform: "node",
    define: { "import.meta.env.VITE_SUPABASE_URL": '""', "import.meta.env.VITE_SUPABASE_ANON_KEY": '""' },
    plugins: [{ name: "no-network", setup(builder) {
      builder.onResolve({ filter: /^@supabase\/supabase-js$/ }, () => ({ path: "stub", namespace: "stub" }));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export const createClient = () => { throw Error('Unexpected client'); };", loader: "js"
      }));
    } }],
  });
  const code = Buffer.from(result.outputFiles[0].contents).toString("base64");
  return { module: await import("data:text/javascript;base64," + code + "#" + ++moduleNumber), replacements };
}
function authClient(error = null) {
  const calls = [];
  const response = () => ({ data: { session: error ? null : { user: { id: "demo" } } }, error });
  return { calls, auth: {
    verifyOtp: async args => { calls.push(["verify", args]); return response(); },
    exchangeCodeForSession: async code => { calls.push(["code", code]); return response(); },
    setSession: async args => { calls.push(["session", args]); return response(); },
  } };
}

test("convite e recuperação exigem confirmação antes de consumir o token", async () => {
  for (const type of ["invite", "recovery", "signup"]) {
    const { module, replacements } = await loadCallback("https://club.example.test/?token_hash=demo-token&type=" + type);
    const client = authClient();
    assert.equal(await module.finishAuthCallback(client), "confirm");
    assert.equal(await module.finishAuthCallback(client), "confirm");
    assert.deepEqual(client.calls, []);
    assert.deepEqual(replacements, []);
    assert.equal(await module.confirmPasswordCallback(client), "password");
    assert.equal(await module.confirmPasswordCallback(client), "password");
    assert.deepEqual(client.calls, [["verify", { token_hash: "demo-token", type }]]);
    assert.deepEqual(replacements, ["/"]);
  }
});

test("token inválido devolve estado expirado e é removido do endereço", async () => {
  const { module, replacements } = await loadCallback("https://club.example.test/?token_hash=expired&type=invite&portal_invite=1");
  const client = authClient(new Error("expired"));
  assert.equal(await module.finishAuthCallback(client), "confirm");
  assert.equal(await module.confirmPasswordCallback(client), "expired");
  assert.deepEqual(replacements, ["/?portal_invite=1"]);
});

test("callbacks antigos por código e sessão continuam a funcionar", async () => {
  for (const [url, expected] of [
    ["https://club.example.test/?code=demo-code", ["code", "demo-code"]],
    ["https://club.example.test/#access_token=demo&refresh_token=refresh&type=recovery",
      ["session", { access_token: "demo", refresh_token: "refresh" }]],
  ]) {
    const { module, replacements } = await loadCallback(url);
    const client = authClient();
    assert.equal(await module.finishAuthCallback(client), "password");
    assert.deepEqual(client.calls, [expected]);
    assert.deepEqual(replacements, ["/"]);
  }
});

test("visita normal não altera sessão nem endereço", async () => {
  const { module, replacements } = await loadCallback("https://club.example.test/");
  const client = authClient();
  assert.equal(await module.finishAuthCallback(client), "none");
  assert.deepEqual(client.calls, []);
  assert.deepEqual(replacements, []);
});

test("erro de ligação devolvido pelo fornecedor não tenta validar token", async () => {
  const { module, replacements } = await loadCallback("https://club.example.test/?error=access_denied&error_code=otp_expired");
  const client = authClient();
  assert.equal(await module.finishAuthCallback(client), "expired");
  assert.deepEqual(client.calls, []);
  assert.deepEqual(replacements, ["/"]);
});
