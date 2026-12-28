import test from "node:test";
import assert from "node:assert/strict";
import { seal, unseal } from "../../scripts/club-storage-backup.mjs";

test("encrypted storage backup round trips and rejects tampering or wrong password", () => {
  const original = Buffer.from("Documento de teste");
  const encrypted = seal(original, "frase de teste suficientemente longa");
  assert.deepEqual(unseal(encrypted, "frase de teste suficientemente longa"), original);
  assert.throws(() => unseal(encrypted, "outra frase de teste longa"));
  encrypted[encrypted.length - 1] ^= 1;
  assert.throws(() => unseal(encrypted, "frase de teste suficientemente longa"));
});
