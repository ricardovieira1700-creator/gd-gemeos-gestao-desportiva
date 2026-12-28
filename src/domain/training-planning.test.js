import test from "node:test";
import assert from "node:assert/strict";
import { trainingDay, matchesTrainingFilters, trainingTimeRange } from "./training-planning.js";

test("filtra datas pelo dia de Lisboa durante a hora de verão", () => {
  const session = { starts_at: "2026-07-31T23:30:00Z", microcycle_id: "m1", primary_coach: "Rui" };
  assert.equal(trainingDay(session.starts_at), "2026-08-01");
  assert.equal(matchesTrainingFilters(session, { month: "2026-08", periodId: "p1",
    period: { starts_on: "2026-08-01", ends_on: "2026-08-31" }, microId: "m1", coach: "Rui",
    search: "transicao", searchable: "Transição ofensiva" }), true);
  assert.equal(matchesTrainingFilters(session, { month: "2026-07" }), false);
  assert.equal(matchesTrainingFilters(session, { periodId: "missing" }), false);
});

test("valida início e duração antes de gravar", () => {
  assert.equal(trainingTimeRange("invalid", 90), null);
  for (const duration of [0, -1, 241, 1.5, "invalid"]) assert.equal(trainingTimeRange("2026-12-01T10:00:00Z", duration), null);
  assert.deepEqual(trainingTimeRange("2026-12-01T10:00:00Z", 90), {
    starts_at: "2026-12-01T10:00:00.000Z", ends_at: "2026-12-01T11:30:00.000Z",
  });
});
