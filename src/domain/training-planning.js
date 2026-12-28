import { lisbonDay } from "./deadline-alerts.js";
import { normalizeSearch } from "./quick-search.js";

/** Calendar filters use the club's date, even when the device is in another time zone. */
export function trainingDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : lisbonDay(date);
}

export function matchesTrainingFilters(session, filters) {
  const day = trainingDay(session.starts_at);
  const text = normalizeSearch(filters.searchable || "");
  const query = normalizeSearch(filters.search || "");
  const period = filters.period;
  return (!query || text.includes(query))
    && (!filters.month || day.slice(0, 7) === filters.month)
    && (!filters.periodId || !!period && day >= period.starts_on && day <= period.ends_on)
    && (!filters.microId || session.microcycle_id === filters.microId)
    && (!filters.coach || session.primary_coach === filters.coach);
}

/** Return null for invalid or out-of-range training times before any write. */
export function trainingTimeRange(start, duration) {
  const date = new Date(start);
  const minutes = Number(duration);
  if (!Number.isFinite(date.getTime()) || !Number.isInteger(minutes) || minutes < 1 || minutes > 240) return null;
  return { starts_at: date.toISOString(), ends_at: new Date(date.getTime() + minutes * 60000).toISOString() };
}
