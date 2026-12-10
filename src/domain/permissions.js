/**
 * @typedef {{ role: "admin" | "coach" | "health_staff" | "wellbeing_staff", assignedTeamSeasonIds: string[], sensitiveAssignments?: { teamSeasonId: string, domain: "health" | "wellbeing" }[] }} UserAccess
 */

/**
 * @param {UserAccess} user
 * @param {string} teamSeasonId
 */
export function canAccessTeamSeason(user, teamSeasonId) {
  return user.role === "admin" || user.assignedTeamSeasonIds.includes(teamSeasonId);
}

/**
 * @param {UserAccess} user
 */
export function canManageClub(user) {
  return user.role === "admin";
}

/**
 * @param {UserAccess} user
 * @param {string} teamSeasonId
 * @param {"health" | "wellbeing"} domain
 */
export function canAccessSensitiveDomain(user, teamSeasonId, domain) {
  const requiredRole = domain === "health" ? "health_staff" : "wellbeing_staff";
  return user.role === requiredRole
    && (user.sensitiveAssignments ?? []).some((assignment) =>
      assignment.teamSeasonId === teamSeasonId && assignment.domain === domain,
    );
}

/**
 * Availability is a low detail status shared with a team; sensitive records are not.
 * @param {UserAccess} user
 * @param {string} teamSeasonId
 */
export function canViewAvailability(user, teamSeasonId) {
  return canAccessTeamSeason(user, teamSeasonId)
    || canAccessSensitiveDomain(user, teamSeasonId, "health");
}

/**
 * @param {UserAccess} user
 * @param {string} teamSeasonId
 */
export function canManageAvailability(user, teamSeasonId) {
  return canAccessSensitiveDomain(user, teamSeasonId, "health");
}

/**
 * Direction may assign access, but does not receive access to sensitive records.
 * @param {UserAccess} user
 * @param {string} teamSeasonId
 * @param {"health" | "wellbeing"} domain
 */
export function canReadSensitiveRecords(user, teamSeasonId, domain) {
  return canAccessSensitiveDomain(user, teamSeasonId, domain);
}
