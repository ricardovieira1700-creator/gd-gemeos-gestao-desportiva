export const STAFF_ROLES = Object.freeze([
  "admin",
  "director_sport",
  "secretary",
  "fiscal",
  "coordinator",
  "coach",
  "health_staff",
  "wellbeing_staff",
]);

const STAFF_ROLE_LABELS = Object.freeze({
  admin: "Direção",
  director_sport: "Diretor desportivo",
  secretary: "Secretaria",
  fiscal: "Conselho Fiscal",
  coordinator: "Coordenador de escalão",
  coach: "Treinador",
  health_staff: "Equipa de saúde",
  wellbeing_staff: "Bem-estar",
});

/** @param {unknown} role */
export function isInternalStaffRole(role) {
  return typeof role === "string" && STAFF_ROLES.includes(role);
}

/** @param {string} role */
export function staffRoleLabel(role) {
  return STAFF_ROLE_LABELS[role] ?? "Função interna";
}

/** @param {string} role */
export function canManageUserAccounts(role) {
  return false; // Account management is bound to the immutable primary auth user ID on the server.
}

/** @param {string} role */
export function canManageClubFinance(role) {
  return role === "admin" || role === "secretary";
}

/** @param {string} role */
export function canReadClubFinance(role) {
  return role === "admin" || role === "secretary" || role === "fiscal";
}

/** @param {string} role */
export function canBeAssignedToTeam(role) {
  return role === "coach" || role === "coordinator";
}
