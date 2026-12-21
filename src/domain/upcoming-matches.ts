export function lisbonDay(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}
export function isUpcomingMatch(start: string, status?: string, now = new Date()): boolean {
  const day = lisbonDay(start);
  return Boolean(day && status !== "finished" && day >= lisbonDay(now));
}
