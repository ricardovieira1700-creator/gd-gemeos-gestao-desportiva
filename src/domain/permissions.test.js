import test from "node:test";
import assert from "node:assert/strict";
import {
  canAccessTeamSeason,
  canAccessSensitiveDomain,
  canManageAvailability,
  canManageClub,
  canReadSensitiveRecords,
  canViewAvailability,
} from "./permissions.js";

test("direção administra o clube e acede a todas as equipas", () => {
  const user = { role: "admin", assignedTeamSeasonIds: [] };
  assert.equal(canManageClub(user), true);
  assert.equal(canAccessTeamSeason(user, "seniores-2026-27"), true);
});

test("treinador só acede às equipas atribuídas", () => {
  const user = { role: "coach", assignedTeamSeasonIds: ["seniores-2026-27"] };
  assert.equal(canManageClub(user), false);
  assert.equal(canAccessTeamSeason(user, "seniores-2026-27"), true);
  assert.equal(canAccessTeamSeason(user, "juniores-2026-27"), false);
});

test("profissionais só acedem à sua área e às equipas atribuídas", () => {
  const health = {
    role: "health_staff",
    assignedTeamSeasonIds: [],
    sensitiveAssignments: [{ teamSeasonId: "seniores-2026-27", domain: "health" }],
  };
  assert.equal(canAccessSensitiveDomain(health, "seniores-2026-27", "health"), true);
  assert.equal(canAccessSensitiveDomain(health, "seniores-2026-27", "wellbeing"), false);
  assert.equal(canAccessSensitiveDomain(health, "juniores-2026-27", "health"), false);
  assert.equal(canAccessTeamSeason(health, "seniores-2026-27"), false);
});

test("treinadores veem disponibilidade, mas não alteram nem leem registos sensíveis", () => {
  const coach = { role: "coach", assignedTeamSeasonIds: ["seniores-2026-27"] };
  assert.equal(canViewAvailability(coach, "seniores-2026-27"), true);
  assert.equal(canManageAvailability(coach, "seniores-2026-27"), false);
  assert.equal(canReadSensitiveRecords(coach, "seniores-2026-27", "health"), false);
});

test("direção gere o clube, mas não lê registos sensíveis", () => {
  const admin = { role: "admin", assignedTeamSeasonIds: [] };
  assert.equal(canManageClub(admin), true);
  assert.equal(canViewAvailability(admin, "seniores-2026-27"), true);
  assert.equal(canManageAvailability(admin, "seniores-2026-27"), false);
  assert.equal(canReadSensitiveRecords(admin, "seniores-2026-27", "health"), false);
});
