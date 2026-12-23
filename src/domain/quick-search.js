/** @param {string} value */
export function normalizeSearch(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** @param {{injured?: boolean, availability?: {status: string} | null} | null | undefined} player */
export function canCallPlayer(player) {
  return Boolean(player && !player.injured && player.availability?.status !== "unavailable");
}
