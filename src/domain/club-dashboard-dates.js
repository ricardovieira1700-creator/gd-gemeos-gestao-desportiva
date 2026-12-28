import { lisbonDay } from "./deadline-alerts.js";

/** Shift a calendar date without depending on the device time zone. */
export function shiftCalendarDay(day, amount) {
  const date = new Date(day + "T12:00:00Z");
  if (!Number.isFinite(date.getTime())) throw new Error("Data inválida.");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function clubAgendaWindow(today) {
  // Query a slightly wider UTC interval, then filter by the Lisbon calendar day.
  return {
    start: shiftCalendarDay(today, -1) + "T00:00:00Z",
    end: shiftCalendarDay(today, 8) + "T00:00:00Z",
    firstDay: today,
    endDay: shiftCalendarDay(today, 7),
  };
}

export function inClubAgendaWindow(timestamp, window) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return false;
  const day = lisbonDay(date);
  return day >= window.firstDay && day < window.endDay;
}
