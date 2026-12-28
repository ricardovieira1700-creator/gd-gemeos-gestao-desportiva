import test from "node:test";
import assert from "node:assert/strict";
import { nextLisbonTraining, scheduleMatchesTeam } from "./calendar-schedule.js";

test("horário de uma equipa não é atribuído a outra série do mesmo escalão", () => {
  assert.equal(scheduleMatchesTeam("Sub-13 A", "Sub-13 A"), true);
  assert.equal(scheduleMatchesTeam("Sub-13 A", "Sub-13 B"), false);
  assert.equal(scheduleMatchesTeam("Sub-12", "Sub-12"), true);
  assert.equal(scheduleMatchesTeam("Sub-12", "Sub-11"), false);
});

test("próxima sessão respeita a hora de Lisboa e a mudança de semana", () => {
  assert.equal(nextLisbonTraining(0, "19:00", new Date("2026-07-06T17:00:00Z")), "2026-07-06T18:00:00.000Z");
  assert.equal(nextLisbonTraining(0, "19:00", new Date("2026-07-06T19:00:00Z")), "2026-07-13T18:00:00.000Z");
  assert.equal(nextLisbonTraining(0, "19:00", new Date("2026-12-28T17:00:00Z")), "2026-12-28T19:00:00.000Z");
  assert.equal(nextLisbonTraining(8, "19:00"), null);
});
