import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform, Writable } from "node:stream";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { seal, unseal } from "./club-storage-backup.mjs";

const magic = Buffer.from("GDDB0001");
const here = path.dirname(fileURLToPath(import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const discard = () => new Writable({ write(_chunk, _encoding, done) { done(); } });
function processFor(command, args) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env });
  // Drain stderr without logging connection details.
  child.stderr.resume();
  const exit = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("Ferramenta de base de dados indisponível.")));
    child.once("close", code => code === 0 ? resolve() : reject(new Error("A ferramenta de base de dados terminou com erro.")));
  });
  return { child, exit };
}
export async function encryptStream(input, destination, pass) {
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(pass, salt, 32);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const output = createWriteStream(destination, { flags: "wx", mode: 0o600 });
    output.write(Buffer.concat([magic, salt, iv]));
    await pipeline(input, cipher, output);
    await fs.appendFile(destination, cipher.getAuthTag());
  } finally { key.fill(0); }
}
export async function decryptStream(filename, pass, output = discard()) {
  const handle = await fs.open(filename, "r");
  let key;
  try {
    const { size } = await handle.stat();
    if (size < 52) throw new Error("Cópia inválida.");
    const header = Buffer.alloc(36), tag = Buffer.alloc(16);
    await handle.read(header, 0, 36, 0);
    await handle.read(tag, 0, 16, size - 16);
    if (!header.subarray(0, 8).equals(magic)) throw new Error("Formato de cópia inválido.");
    key = scryptSync(pass, header.subarray(8, 24), 32);
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(24, 36));
    decipher.setAuthTag(tag);
    await pipeline(createReadStream(filename, { start: 36, end: size - 17 }), decipher, output);
  } finally { if (key) key.fill(0); await handle.close(); }
}
async function fileHash(filename) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest("hex");
}
async function runStorage(action, dir) {
  const proc = processFor(process.execPath, [path.join(here, "club-storage-backup.mjs"), action, dir]);
  proc.child.stdin.end();
  proc.child.stdout.resume();
  await proc.exit;
}
// Export only to a new private file. Never connect to a database for recovery.
export async function exportDatabaseArchive(directory, destination, pass) {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Pasta inválida.");
  await verifyBackup(directory, pass);
  const target = path.resolve(destination), parent = await fs.realpath(path.dirname(target));
  const repo = await fs.realpath(process.cwd());
  const parentStat = await fs.stat(parent);
  if (parent === repo || parent.startsWith(repo + path.sep) || (parentStat.mode & 0o077) !== 0)
    throw new Error("Usa uma pasta privada fora do projeto.");
  const output = createWriteStream(target, { flags: "wx", mode: 0o600 });
  let created = false;
  output.once("open", () => { created = true; });
  try { await decryptStream(path.join(directory, "database.enc"), pass, output); }
  catch (error) { if (created) await fs.rm(target, { force: true }); throw error; }
}
// A single scheduler may write/prune at a time. Never break a lock automatically.
export async function acquireBackupLock(parent) {
  const lock = path.join(parent, ".gd-backup-lock");
  try { await fs.mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === "EEXIST") throw new Error("Já existe uma cópia em curso ou um bloqueio por verificar.");
    throw error;
  }
  try { await fs.writeFile(path.join(lock, "owner.json"), JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { flag: "wx", mode: 0o600 }); }
  catch (error) { await fs.rm(lock, { recursive: true, force: true }); throw error; }
  return async () => { await fs.rm(lock, { recursive: true, force: true }); };
}
export function eligibleBackupName(name) {
  return /^gd-backup-\d{8}T\d{9}Z-[a-f0-9]{12}$/.test(name);
}
async function verifyBackup(dir, pass) {
  const manifest = JSON.parse(unseal(await fs.readFile(path.join(dir, "verified.enc")), pass).toString("utf8"));
  if (manifest.version !== 1 || !Number.isFinite(Date.parse(manifest.completedAt)) ||
      !/^[a-f0-9]{64}$/.test(manifest.databaseSha256)) throw new Error("Manifesto inválido.");
  const db = path.join(dir, "database.enc");
  if (await fileHash(db) !== manifest.databaseSha256 ||
      await fileHash(path.join(dir, "storage", "manifest.enc")) !== manifest.storageManifestSha256)
    throw new Error("A cópia foi alterada.");
  await decryptStream(db, pass);
  await runStorage("verify", path.join(dir, "storage"));
  return manifest;
}
async function verifyProjectIdentity() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  const query = processFor("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c",
    "select public.backup_project_identity()"]);
  query.child.stdin.end();
  let dbIdentity = "";
  query.child.stdout.setEncoding("utf8");
  query.child.stdout.on("data", chunk => { if (dbIdentity.length < 200) dbIdentity += chunk; });
  await query.exit;
  const response = await fetch(url.replace(/\/$/, "") + "/rest/v1/rpc/backup_project_identity", {
    method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: "{}", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Não foi possível verificar a origem da cópia.");
  const apiIdentity = await response.json();
  if (typeof apiIdentity !== "string" || !/^[a-f0-9-]{36}$/i.test(apiIdentity) || dbIdentity.trim() !== apiIdentity)
    throw new Error("A base de dados e o armazenamento pertencem a projetos diferentes.");
}
async function publishStatus(state, completedAt, bytes, digest) {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, GD_BACKUP_CLUB_ID: club } = process.env;
  if (!url || !key || !club) throw new Error("Falta configurar o registo de estado.");
  const response = await fetch(url.replace(/\/$/, "") + "/rest/v1/rpc/record_club_backup", {
    method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ p_club: club, p_state: state, p_completed: completedAt, p_bytes: bytes, p_sha256: digest }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Não foi possível registar o estado da cópia.");
}
async function main() {
  const [action, target, destination] = process.argv.slice(2);
  const pass = process.env.GD_BACKUP_PASSPHRASE;
  if (!["backup", "verify", "export-db"].includes(action) || !target || !path.isAbsolute(target) || !pass || pass.length < 16)
    throw new Error("Indica backup, verify ou export-db, uma pasta absoluta e uma frase de segurança com pelo menos 16 caracteres.");
  const root = path.resolve(target), repo = path.resolve(process.cwd());
  const parent = await fs.realpath(action === "backup" ? root : path.dirname(root));
  const parentStat = await fs.stat(parent);
  if (parent === repo || parent.startsWith(repo + path.sep) || (parentStat.mode & 0o077) !== 0 ||
      (typeof process.getuid === "function" && parentStat.uid !== process.getuid()))
    throw new Error("Usa uma pasta privada própria fora do projeto.");
  if (action === "export-db") {
    if (!destination || !path.isAbsolute(destination)) throw new Error("Indica um ficheiro de destino absoluto.");
    await exportDatabaseArchive(root, destination, pass);
    console.log("Arquivo PostgreSQL exportado para o destino privado.");
    return;
  }
  if (action === "verify") {
    const stat = await fs.lstat(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Pasta inválida.");
    await verifyBackup(root, pass);
    console.log("Cópia verificada.");
    return;
  }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.GD_BACKUP_CLUB_ID ||
      !process.env.PGHOST || !process.env.PGDATABASE || !process.env.PGUSER || !process.env.PGPASSWORD)
    throw new Error("Configura a ligação à base de dados, ao armazenamento e ao clube.");
  const days = Number(process.env.GD_BACKUP_RETENTION_DAYS || 30);
  if (!Number.isInteger(days) || days < 2 || days > 365) throw new Error("A retenção deve ficar entre 2 e 365 dias.");
  await verifyProjectIdentity();
  const releaseLock = await acquireBackupLock(parent);
  try {
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const dir = path.join(parent, "gd-backup-" + stamp + "-" + randomBytes(6).toString("hex"));
  await fs.mkdir(dir, { mode: 0o700 });
  let verified = false;
  try {
    const dump = processFor("pg_dump", ["--format=custom", "--no-owner"]);
    dump.child.stdin.end();
    try { await Promise.all([encryptStream(dump.child.stdout, path.join(dir, "database.enc"), pass), dump.exit]); }
    catch (error) { dump.child.kill(); throw error; }
    // Read and decompress the full archive without connecting to a database.
    const list = processFor("pg_restore", ["--file=-"]);
    list.child.stdout.resume();
    try { await Promise.all([decryptStream(path.join(dir, "database.enc"), pass, list.child.stdin), list.exit]); }
    catch (error) { list.child.kill(); throw error; }
    await runStorage("backup", path.join(dir, "storage"));
    await runStorage("verify", path.join(dir, "storage"));
    const completedAt = new Date().toISOString();
    const databaseSha256 = await fileHash(path.join(dir, "database.enc"));
    const manifest = { version: 1, completedAt, databaseSha256,
      storageManifestSha256: await fileHash(path.join(dir, "storage", "manifest.enc")) };
    await fs.writeFile(path.join(dir, "verified.enc"), seal(Buffer.from(JSON.stringify(manifest)), pass), { mode: 0o600, flag: "wx" });
    await verifyBackup(dir, pass);
    verified = true;
    const bytes = (await fs.stat(path.join(dir, "database.enc"))).size;
    await publishStatus("verified", completedAt, bytes, databaseSha256);
    // Only prune older, independently verified backups created by this tool.
    for (const entry of await fs.readdir(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || !eligibleBackupName(entry.name) || entry.name === path.basename(dir)) continue;
      const old = path.join(parent, entry.name);
      try {
        const previous = await verifyBackup(old, pass);
        if (Date.now() - Date.parse(previous.completedAt) > days * 86400000) await fs.rm(old, { recursive: true });
      } catch { /* Leave unverified archives untouched. */ }
    }
    console.log("Cópia cifrada e verificada. Estado atualizado.");
  } catch (error) {
    if (!verified) {
      await fs.rm(dir, { recursive: true, force: true });
      try { await publishStatus("failed", new Date().toISOString(), null, null); } catch { /* Local failure remains visible to scheduler. */ }
    }
    throw error;
  }
  } finally { await releaseLock(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(() => { console.error("A cópia não foi concluída ou o estado não foi atualizado. Verifica a configuração e o agendamento."); process.exitCode = 1; });
