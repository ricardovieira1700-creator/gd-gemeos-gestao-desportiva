import test from "node:test";
import assert from "node:assert/strict";
import {
  canAccessTeamSeason,
  canAccessSensitiveDomain,
  canManageAvailability,
  canManageClub,
  canManageFinance,
  canManageUsers,
  canReadFinance,
  canReadSensitiveRecords,
  canViewAvailability,
} from "./permissions.js";

test("direção administra o clube e acede a todas as equipas", () => {
  const user = { role: "admin", assignedTeamSeasonIds: [] };
  assert.equal(canManageClub(user), true);
  assert.equal(canAccessTeamSeason(user, "seniores-2026-27"), true);
  assert.equal(canManageUsers(user), false);
});

test("diretor desportivo acede a todas as equipas sem gerir contas ou finanças", () => {
  const user = { role: "director_sport", assignedTeamSeasonIds: [] };
  assert.equal(canAccessTeamSeason(user, "seniores"), true);
  assert.equal(canAccessTeamSeason(user, "sub-17"), true);
  assert.equal(canManageUsers(user), false);
  assert.equal(canManageFinance(user), false);
  assert.equal(canReadFinance(user), false);
});

test("coordenadores só acedem às equipas atribuídas e podem planear nelas", () => {
  const user = { role: "coordinator", assignedTeamSeasonIds: ["sub-17"] };
  assert.equal(canAccessTeamSeason(user, "sub-17"), true);
  assert.equal(canAccessTeamSeason(user, "seniores"), false);
  assert.equal(canManageUsers(user), false);
});

test("secretaria gere finanças, conselho fiscal consulta e nenhum gere contas", () => {
  const secretary = { role: "secretary", assignedTeamSeasonIds: [] };
  const fiscal = { role: "fiscal", assignedTeamSeasonIds: [] };
  assert.equal(canManageFinance(secretary), true);
  assert.equal(canReadFinance(secretary), true);
  assert.equal(canManageFinance(fiscal), false);
  assert.equal(canReadFinance(fiscal), true);
  assert.equal(canManageUsers(secretary), false);
  assert.equal(canManageUsers(fiscal), false);
});

test("conta desativada não tem acesso a equipa, clube, finanças ou dados sensíveis", () => {
  const user = { role: "admin", isActive: false, assignedTeamSeasonIds: [] };
  assert.equal(canAccessTeamSeason(user, "seniores"), false);
  assert.equal(canManageClub(user), false);
  assert.equal(canManageUsers(user), false);
  assert.equal(canManageFinance(user), false);
  assert.equal(canReadFinance(user), false);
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
