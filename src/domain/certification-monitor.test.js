import test from "node:test";
import assert from "node:assert/strict";
import { certificationDaysUntil, certificationMonitor } from "./certification-monitor.js";

test("calcula dias de calendário sem diferenças de hora de verão", () => {
  assert.equal(certificationDaysUntil("2026-03-30", "2026-03-28"), 2);
  assert.equal(certificationDaysUntil("2026-03-27", "2026-03-28"), -1);
});

test("ignora datas inválidas em vez de as deslocar para outro mês", () => {
  assert.ok(Number.isNaN(certificationDaysUntil("2026-02-31", "2026-03-01")));
  assert.ok(Number.isNaN(certificationDaysUntil("2026-01-01", "inválida")));
  const result = certificationMonitor([], [{ id: "1", title: "Prazo", category: "Acesso", status: "pending", due_on: "2026-02-31", evidence_document_id: null }], [], "2026-03-01");
  assert.equal(result.rows[0].due, null);
  assert.equal(result.overdue, 0);
});

test("conta uma só vez os itens com prazo e documento a expirar", () => {
  const result = certificationMonitor([], [{ id: "1", title: "Prazo", category: "Acesso", status: "pending", due_on: "2026-03-29", evidence_document_id: "d" }],
    [{ id: "d", title: "Documento", expires_on: "2026-03-30" }], "2026-03-28");
  assert.equal(result.upcoming, 1);
  assert.equal(result.expiring, 1);
  assert.equal(result.attention, 1);
});

test("agrupa por área e assinala comprovativos e prazos sem alterar os registos", () => {
  const criteria = [
    { id: "1", title: "Plano · Tarefa", category: "Preparação interna", status: "pending", due_on: "2026-03-27", evidence_document_id: null },
    { id: "2", title: "Critério 2 · Formação", category: "Área de avaliação", status: "complete", due_on: "2026-03-29", evidence_document_id: "d" },
    { id: "3", title: "Outro", category: "Acesso", status: "not_applicable", due_on: "2026-03-27", evidence_document_id: null },
    { id: "4", title: "Antigo", category: "Referência anterior", status: "pending", due_on: null, evidence_document_id: null },
  ];
  const result = certificationMonitor([{ title: "Plano" }, { title: "Formação" }], criteria,
    [{ id: "d", title: "Documento", expires_on: "2026-03-28" }], "2026-03-28");
  assert.equal(result.rows.length, 3);
  assert.equal(result.missing, 1);
  assert.equal(result.overdue, 1);
  assert.equal(result.expiring, 1);
  assert.equal(result.upcoming, 0);
  assert.equal(result.rows[1].area, "Formação");
  assert.equal(criteria[0].status, "pending");
});
