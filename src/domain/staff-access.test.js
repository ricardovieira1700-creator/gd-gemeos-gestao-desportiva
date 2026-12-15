import test from "node:test";
import assert from "node:assert/strict";
import {
  canBeAssignedToTeam,
  canManageClubFinance,
  canManageUserAccounts,
  canReadClubFinance,
  isInternalStaffRole,
  staffRoleLabel,
} from "./staff-access.js";

test("only internal staff roles are valid account profiles", () => {
  for (const role of ["admin", "director_sport", "secretary", "fiscal", "coordinator", "coach"]) {
    assert.equal(isInternalStaffRole(role), true);
  }
  assert.equal(isInternalStaffRole("athlete"), false);
  assert.equal(isInternalStaffRole("guardian"), false);
  assert.equal(isInternalStaffRole("parent"), false);
});

test("client-side role alone never grants account management", () => {
  assert.equal(canManageUserAccounts("admin"), false);
  assert.equal(canManageUserAccounts("director_sport"), false);
  for (const role of ["secretary", "fiscal", "coordinator", "coach"]) {
    assert.equal(canManageUserAccounts(role), false);
  }
});

test("financial permissions distinguish management from audit", () => {
  assert.equal(canManageClubFinance("admin"), true);
  assert.equal(canManageClubFinance("secretary"), true);
  assert.equal(canManageClubFinance("fiscal"), false);
  assert.equal(canReadClubFinance("fiscal"), true);
  assert.equal(canReadClubFinance("coach"), false);
});

test("only coaches and coordinators are assignable to teams", () => {
  assert.equal(canBeAssignedToTeam("coach"), true);
  assert.equal(canBeAssignedToTeam("coordinator"), true);
  assert.equal(canBeAssignedToTeam("secretary"), false);
  assert.equal(canBeAssignedToTeam("fiscal"), false);
  assert.match(staffRoleLabel("fiscal"), /Fiscal/);
});
