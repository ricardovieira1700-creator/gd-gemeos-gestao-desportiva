import test from "node:test";
import assert from "node:assert/strict";
import { financialEntry, expenseTotals } from "./club-finance.js";

test("valida valores e datas financeiras", () => {
  assert.deepEqual(financialEntry("  Bola  ", "12.35", ["2026-12-28"]), { title: "Bola", amount: 12.35 });
  for (const value of ["", "0", "-1", "1.001", "Infinity", "100000000"]) assert.ok(financialEntry("Bola", value, []).error);
  assert.ok(financialEntry("  ", "1", []).error);
  assert.ok(financialEntry("Bola", "1", ["2026-02-30"]).error);
});
test("separa despesas pagas e pendentes sem erros de cêntimos", () => {
  assert.deepEqual(expenseTotals([{ amount: 0.1, paid_at: "2026-12-28" }, { amount: 0.2, paid_at: "2026-12-28" }, { amount: 1, paid_at: null }]), { paid: 0.3, pending: 1, total: 1.3 });
});
