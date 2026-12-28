import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// Local recovery snapshots on macOS. Keys remain in the login keychain.
const service = "GD Gemeos local backup v1";
const project = "xpeazqselpfuklkzbobc";
const security = "/usr/bin/security";
const magic = Buffer.from("GDSNAP01");
const require = createRequire(process.env.GD_OPENPGP_ROOT || import.meta.url);
function keychainKey(create = false) {
  try {
    return Buffer.from(execFileSync(security, ["find-generic-password", "-s", service, "-a", project, "-w"], { encoding: "utf8", stdio: ["ignore","pipe","pipe"] }).trim(), "base64");
  } catch {
    if (!create) throw new Error("Chave de recuperação indisponível no porta-chaves.");
    const key = randomBytes(32);
    execFileSync(security, ["-i"], { input: `add-generic-password -s "${service}" -a "${project}" -w "${key.toString("base64")}"\n`, stdio: ["pipe","pipe","pipe"] });
    return key;
  }
}
function encrypt(data, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), body]);
}
function decrypt(data, key) {
  if (data.length < 36 || !data.subarray(0,8).equals(magic)) throw new Error("Formato inválido.");
  const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(8,20));
  cipher.setAuthTag(data.subarray(20,36));
  return Buffer.concat([cipher.update(data.subarray(36)), cipher.final()]);
}
function validateTables(tables) {
  if (!Array.isArray(tables)) throw new Error("Tabelas inválidas.");
  for (const table of tables) {
    if (!/^(private\.)?[a-z_][a-z0-9_]*$/.test(table.name) || !Array.isArray(table.rows) || table.rows.length !== table.count)
      throw new Error("Contagem inválida.");
    if (["club_canva_connections","club_canva_oauth_states","club_whatsapp_webhook_receipts","private.club_login_attempts"].includes(table.name)
      || table.rows.some(row => ["login_code","access_token","refresh_token","password","token","code"].some(k => k in row)))
      throw new Error("Credenciais não podem integrar esta cópia.");
  }
}
async function main() {
  const [action, file] = process.argv.slice(2);
  if (!["init-recipient","start","append-pgp","verify"].includes(action) || !file || !path.isAbsolute(file))
    throw new Error("Indica uma ação e um caminho absoluto.");
  const key = keychainKey(action === "init-recipient" || action === "start");
  if (key.length !== 32) throw new Error("Chave inválida.");
  try {
    if (action === "init-recipient") {
      const pgp = require("openpgp");
      const pair = await pgp.generateKey({type:"rsa",rsaBits:3072,userIDs:[{name:"GD Gémeos local backup"}],format:"object"});
      await fs.writeFile(file, encrypt(Buffer.from(pair.privateKey.write()),key), {flag:"wx",mode:0o600});
      console.log(Buffer.from(pair.publicKey.write()).toString("base64"));
      return;
    }
    if (action === "start") {
      let input = ""; for await (const chunk of process.stdin) input += chunk;
      const header = JSON.parse(input);
      if (header.version !== 1 || header.project !== project || !Array.isArray(header.expected)) throw new Error("Cabeçalho inválido.");
      await fs.writeFile(file, encrypt(Buffer.from(JSON.stringify(header)),key).toString("base64")+"\n",{flag:"wx",mode:0o600});
      return;
    }
    if (action === "append-pgp") {
      const pgp = require("openpgp");
      const recipientFile = path.join(path.dirname(file), "recipient-private.enc");
      const privateKey = await pgp.readPrivateKey({binaryKey:decrypt(await fs.readFile(recipientFile),key)});
      let input = ""; for await (const chunk of process.stdin) input += chunk;
      const message = await pgp.readMessage({binaryMessage:Buffer.from(input.trim(),"base64")});
      const {data} = await pgp.decrypt({message,decryptionKeys:privateKey});
      const record = JSON.parse(data); validateTables(record.tables);
      await fs.access(file);
      await fs.appendFile(file,encrypt(Buffer.from(JSON.stringify(record)),key).toString("base64")+"\n");
      return;
    }
    const records = (await fs.readFile(file,"utf8")).trim().split("\n").map(line => JSON.parse(decrypt(Buffer.from(line,"base64"),key).toString("utf8")));
    const [header,...parts] = records;
    const tables = parts.flatMap(part => part.tables); validateTables(tables);
    const actual = tables.map(t => t.name).sort();
    if (JSON.stringify(actual) !== JSON.stringify([...header.expected].sort())) throw new Error("Cópia incompleta.");
    console.log(JSON.stringify({verified:true,tables:tables.length,rows:tables.reduce((n,t)=>n+t.count,0),sha256:createHash("sha256").update(JSON.stringify(tables)).digest("hex")}));
  } finally { key.fill(0); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
