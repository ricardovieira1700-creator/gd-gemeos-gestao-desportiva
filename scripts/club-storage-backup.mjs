import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

// Each file is independently authenticated. The manifest contains the original paths.
const magic = Buffer.from("GDSTORE1");
export function seal(bytes, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), encrypted]);
  } finally { key.fill(0); }
}
export function distinctProjectOrigins(source, target) {
  try {
    if (!source || !target) return false;
    const a = new URL(source), b = new URL(target);
    return ["https:", "http:"].includes(a.protocol) && ["https:", "http:"].includes(b.protocol)
      && !a.username && !a.password && !b.username && !b.password && a.origin !== b.origin;
  } catch { return false; }
}
export function unseal(bytes, passphrase) {
  if (bytes.length < 52 || !bytes.subarray(0, 8).equals(magic)) throw new Error("Formato de cópia inválido.");
  const key = scryptSync(passphrase, bytes.subarray(8, 24), 32);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(24, 36));
    decipher.setAuthTag(bytes.subarray(36, 52));
    return Buffer.concat([decipher.update(bytes.subarray(52)), decipher.final()]);
  } finally { key.fill(0); }
}
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function main() {
  const [action, directory] = process.argv.slice(2);
  const pass = process.env.GD_BACKUP_PASSPHRASE;
  if (!["backup", "verify", "restore"].includes(action) || !directory || !path.isAbsolute(directory) || !pass || pass.length < 16)
    throw new Error("Indica backup, verify ou restore, uma pasta absoluta e GD_BACKUP_PASSPHRASE com pelo menos 16 caracteres.");
  const root = path.resolve(directory);
  const repo = path.resolve(process.cwd());
  if (root === repo || root.startsWith(repo + path.sep)) throw new Error("Guarda a cópia fora do projeto.");
  if (action === "verify") {
    const manifest = JSON.parse(unseal(await fs.readFile(path.join(root, "manifest.enc")), pass).toString("utf8"));
    if (manifest.version !== 1 || !Array.isArray(manifest.files)) throw new Error("Manifesto inválido.");
    for (const file of manifest.files) {
      if (!/^[0-9a-f]{32}\.enc$/.test(file.archive)) throw new Error("Referência inválida.");
      const bytes = unseal(await fs.readFile(path.join(root, file.archive)), pass);
      if (bytes.length !== file.size || hash(bytes) !== file.sha256) throw new Error("Ficheiro danificado.");
    }
    console.log("Cópia verificada: " + manifest.files.length + " ficheiros.");
    return;
  }
  if (action === "restore") {
    const url = process.env.GD_RESTORE_SUPABASE_URL, key = process.env.GD_RESTORE_SERVICE_ROLE_KEY;
    if (!url || !key || process.env.GD_RESTORE_CONFIRM !== url || !distinctProjectOrigins(process.env.SUPABASE_URL, url))
      throw new Error("Indica um projeto de recuperação separado e confirma o respetivo URL.");
    const manifest = JSON.parse(unseal(await fs.readFile(path.join(root, "manifest.enc")), pass).toString("utf8"));
    if (manifest.version !== 1 || !Array.isArray(manifest.files) || !Array.isArray(manifest.buckets)) throw new Error("Manifesto inválido.");
    // Validate the entire archive before uploading anything.
    for (const file of manifest.files) {
      if (!/^[0-9a-f]{32}\.enc$/.test(file.archive) || !manifest.buckets.some(b => b.id === file.bucket)
        || typeof file.path !== "string" || file.path.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Referência inválida.");
      const bytes = unseal(await fs.readFile(path.join(root, file.archive)), pass);
      if (bytes.length !== file.size || hash(bytes) !== file.sha256) throw new Error("Ficheiro danificado.");
    }
    const target = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const existing = await target.storage.listBuckets();
    if (existing.error || !existing.data) throw new Error("Não foi possível verificar o projeto de recuperação.");
    // Never overwrite existing buckets or objects.
    if (manifest.buckets.some(b => existing.data.some(e => e.id === b.id))) throw new Error("Os espaços de destino já existem. Usa um projeto de recuperação vazio.");
    for (const bucket of manifest.buckets) {
      const created = await target.storage.createBucket(bucket.id, { public: false });
      if (created.error) throw new Error("Não foi possível criar um espaço privado.");
    }
    for (const file of manifest.files) {
      const bytes = unseal(await fs.readFile(path.join(root, file.archive)), pass);
      const result = await target.storage.from(file.bucket).upload(file.path, bytes, { contentType: file.contentType || "application/octet-stream", upsert: false });
      if (result.error) throw new Error("A recuperação parou. Verifica o projeto de recuperação antes de repetir.");
    }
    console.log("Ficheiros recuperados no projeto separado: " + manifest.files.length + ".");
    return;
  }
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Configura SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente seguro.");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: buckets, error } = await client.storage.listBuckets();
  if (error || !buckets) throw new Error("Não foi possível listar os espaços de ficheiros.");
  await fs.mkdir(root, { mode: 0o700 });
  const manifest = { version: 1, createdAt: new Date().toISOString(), buckets: buckets.map(b => ({ id: b.id, public: b.public })), files: [] };
  async function visit(bucket, prefix) {
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await client.storage.from(bucket).list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data) throw new Error("Falha ao listar ficheiros.");
      for (const entry of data) {
        const name = prefix ? prefix + "/" + entry.name : entry.name;
        if (!entry.id) { await visit(bucket, name); continue; }
        const result = await client.storage.from(bucket).download(name);
        if (result.error || !result.data) throw new Error("Falha ao descarregar um ficheiro.");
        const bytes = Buffer.from(await result.data.arrayBuffer());
        const archive = randomBytes(16).toString("hex") + ".enc";
        await fs.writeFile(path.join(root, archive), seal(bytes, pass), { mode: 0o600, flag: "wx" });
        manifest.files.push({ bucket, path: name, archive, size: bytes.length, sha256: hash(bytes), contentType: result.data.type });
      }
      if (data.length < 100) break;
    }
  }
  for (const bucket of buckets) await visit(bucket.id, "");
  await fs.writeFile(path.join(root, "manifest.enc"), seal(Buffer.from(JSON.stringify(manifest)), pass), { mode: 0o600, flag: "wx" });
  console.log("Cópia criada: " + manifest.files.length + " ficheiros. Executa verify antes de a considerar válida.");
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
