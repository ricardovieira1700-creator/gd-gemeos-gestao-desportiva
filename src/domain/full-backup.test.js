import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { Writable } from "node:stream";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { encryptStream, decryptStream, eligibleBackupName } from "../../scripts/club-backup.mjs";

test("database archive authenticates data and rejects wrong keys and tampering", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gd-backup-test-"));
  const file = path.join(dir, "database.enc"), pass = "test-only-passphrase";
  try {
    await encryptStream(Readable.from([Buffer.from("synthetic database archive")]), file, pass);
    const chunks = [];
    await decryptStream(file, pass, new Writable({ write(chunk, _enc, done) { chunks.push(chunk); done(); } }));
    assert.equal(Buffer.concat(chunks).toString(), "synthetic database archive");
    await assert.rejects(decryptStream(file, "wrong passphrase"));
    const bytes = await fs.readFile(file); bytes[38] ^= 1; await fs.writeFile(file, bytes);
    await assert.rejects(decryptStream(file, pass));
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
test("backup retention only recognizes generated directory names", () => {
  assert.equal(eligibleBackupName("gd-backup-20261228T123456789Z-abcdef123456"), true);
  assert.equal(eligibleBackupName("other-backup"), false);
  assert.equal(eligibleBackupName("gd-backup-../../other"), false);
});

import { distinctProjectOrigins } from "../../scripts/club-storage-backup.mjs";
test("restore requires a distinct configured origin", () => {
  assert.equal(distinctProjectOrigins(undefined, "https://example.test"), false);
  assert.equal(distinctProjectOrigins("https://example.test/", "https://example.test"), false);
  assert.equal(distinctProjectOrigins("https://source.test", "https://restore.test"), true);
});

import { acquireBackupLock } from "../../scripts/club-backup.mjs";
test("backup lock excludes concurrent runs and is released", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gd-lock-test-"));
  try {
    const release = await acquireBackupLock(dir);
    await assert.rejects(acquireBackupLock(dir), /Já existe/);
    const stat = await fs.stat(path.join(dir, ".gd-backup-lock"));
    assert.equal(stat.mode & 0o077, 0);
    await release();
    const next = await acquireBackupLock(dir);
    await next();
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
