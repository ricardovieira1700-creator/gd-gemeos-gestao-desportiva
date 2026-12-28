import { normalizeSearch } from "./quick-search.js";

/** Clamp editable scores to the same range as the on-screen controls. */
export function marketingScore(value) {
  const number = Number(value);
  return String(Number.isFinite(number) ? Math.min(99, Math.max(0, Math.trunc(number))) : 0);
}

/** Select a saved background first, then a background named for the publication type. */
export function marketingTemplate(templates, preferredId, typeLabel) {
  return templates.find(item => item.id === preferredId)
    ?? templates.find(item => normalizeSearch(item.name).includes(normalizeSearch(typeLabel)))
    ?? null;
}

/** Prefer a live match, then the next scheduled match, then the latest match. */
export function marketingGame(games, now = Date.now()) {
  return games.find(game => game.status === "live")
    ?? [...games].reverse().find(game => game.status === "scheduled" && Date.parse(game.kickoff_at) >= now)
    ?? games[0] ?? null;
}
