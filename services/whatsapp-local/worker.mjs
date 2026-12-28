import whatsapp from "whatsapp-web.js";
import QRCode from "qrcode";
import { randomUUID } from "node:crypto";
import { mkdir, chmod, readFile, writeFile, rm, realpath, readdir } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { deliverJob } from "./worker-core.mjs";

const { Client, LocalAuth } = whatsapp;
const url = process.env.SUPABASE_URL;
const key = process.env.WA_WORKER_SECRET;
const club = process.env.WA_CLUB_ID;
const directory = process.env.WA_SESSION_DIR;
if (!url || !key || !/^[0-9a-f-]{36}$/i.test(club ?? "") || !directory || !isAbsolute(directory))
  throw new Error("Configura SUPABASE_URL, WA_WORKER_SECRET, WA_CLUB_ID e WA_SESSION_DIR absoluto.");
const root = resolve(directory);
const inRepo = relative(resolve(import.meta.dirname, "../.."), root);
if (!inRepo.startsWith("..") || root === "/") throw new Error("A sessão deve ficar fora do repositório.");
await mkdir(root, { recursive: true, mode: 0o700 });
const actualRoot = await realpath(root);
const repoRoot = await realpath(resolve(import.meta.dirname, "../.."));
const actualRelative = relative(repoRoot, actualRoot);
if (!actualRelative.startsWith("../") || actualRoot === "/") throw new Error("A sessão deve ficar fora do repositório.");
const sentinel = resolve(actualRoot, ".gd-gemeos-whatsapp-local");
const entries = await readdir(actualRoot);
if (entries.length && !entries.includes(".gd-gemeos-whatsapp-local"))
  throw new Error("Usa uma pasta privada dedicada e vazia para a sessão.");
if (!entries.includes(".gd-gemeos-whatsapp-local")) await writeFile(sentinel, "GD Gémeos WhatsApp Local\n", { mode: 0o600, flag: "wx" });
await chmod(actualRoot, 0o700);
if (key.length < 32 || new URL(url).protocol !== "https:" && !url.startsWith("http://127.0.0.1:"))
  throw new Error("Configura um endereço HTTPS e um segredo de pelo menos 32 caracteres.");
const endpoint = url.replace(/\/$/, "") + "/functions/v1/wa-local-worker";
const marker = resolve(root, "generation-" + club);
const session = resolve(root, "session-" + club);
async function clearSession() {
  await rm(session, { recursive: true, force: true });
  await rm(marker, { force: true });
}
const worker = randomUUID();
let client = null, generation = -1, ready = false, closing = false, sending = false;
let lifecycle = Promise.resolve();
async function rpc(action, data = {}) {
  const response = await fetch(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json", "x-worker-secret": key },
    body: JSON.stringify({ club, worker, action, data }) });
  if (!response.ok) throw new Error("Falha na ligação à fila.");
  return await response.json();
}
async function state(value, gen, desired, qr = null) {
  await rpc("state", { state: value, generation: gen, desired, qr });
}
async function closeClient(logout) {
  ready = false;
  const old = client;
  client = null;
  if (!old) return;
  try { if (logout) await old.logout(); else await old.destroy(); } catch { /* Reconcile on next heartbeat. */ }
}
async function reconcile(control) {
  if (!control.owned) { await closeClient(false); return; }
  if (!control.desired) {
    await closeClient(true);
    await clearSession();
    generation = control.generation;
    await state("disconnected", generation, false);
    return;
  }
  if (client && generation === control.generation) {
    if (ready) await state("ready", generation, true);
    return;
  }
  await closeClient(false);
  generation = control.generation;
  const gen = generation;
  let previous = null;
  try { previous = await readFile(marker, "utf8"); } catch {}
  if (previous !== String(gen)) {
    await clearSession();
    await writeFile(marker, String(gen), { mode: 0o600 });
  }
  await state("connecting", gen, true);
  const instance = new Client({
    authStrategy: new LocalAuth({ clientId: club, dataPath: root }),
    puppeteer: { headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) }
  });
  client = instance;
  const publish = async (value, qr = null) => {
    if (client === instance && generation === gen) await state(value, gen, true, qr);
  };
  instance.on("qr", async code => {
    try { await publish("qr", await QRCode.toDataURL(code, { width: 280, margin: 2 })); } catch {}
  });
  instance.on("ready", () => { if (client === instance) { ready = true; void publish("ready").catch(() => {}); } });
  instance.on("auth_failure", () => {
    if (client === instance) {
      ready = false;
      void publish("error").catch(() => {});
      lifecycle = lifecycle.then(() => closeClient(false)).catch(() => {});
    }
  });
  instance.on("disconnected", () => {
    if (client === instance) {
      ready = false;
      void publish("error").catch(() => {});
      lifecycle = lifecycle.then(() => closeClient(false)).catch(() => {});
    }
  });
  // Initialization can wait for a QR scan. Heartbeats continue independently.
  void instance.initialize().catch(() => {
    if (client === instance) {
      ready = false;
      void publish("error").catch(() => {});
      lifecycle = lifecycle.then(() => closeClient(false)).catch(() => {});
    }
  });
}
async function processOne() {
  if (!ready || !client || sending) return;
  sending = true;
  try {
    const job = await rpc("claim");
    if (!job.id) return;
    const instance = client;
    const outcome = await deliverJob(job, {
      authorize: async j => {
        if (!ready || client !== instance) return false;
        return (await rpc("authorize", { id: j.id, claim: j.claim })).allowed === true;
      },
      getNumberId: phone => instance.getNumberId(phone),
      sendMessage: (id, message) => instance.sendMessage(id, message, { sendSeen: false })
    });
    // If this write fails the next owner marks the job unknown, never pending.
    await rpc("finish", { id: job.id, claim: job.claim, ...outcome });
  } finally { sending = false; }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function loop() {
  while (!closing) {
    try {
      const control = await rpc("heartbeat");
      lifecycle = lifecycle.then(() => reconcile(control)).catch(() => {});
      await lifecycle;
      if (control.owned && !control.stopped) void processOne().catch(() => {});
    } catch { /* Retry connection without logging personal data. */ }
    await sleep(5000);
  }
  while (sending) await sleep(100);
  await closeClient(false);
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { closing = true; });
await loop();
