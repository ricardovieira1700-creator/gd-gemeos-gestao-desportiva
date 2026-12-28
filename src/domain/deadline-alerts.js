import { certificationDaysUntil } from "./certification-monitor.js";

/** Automatic internal reminders for document expiry and unfinished criteria. */
export function deadlineAlerts(documents, criteria, today) {
  const alerts = [];
  for (const doc of documents) {
    if (!doc.expires_on) continue;
    const days = certificationDaysUntil(doc.expires_on, today);
    if (Number.isFinite(days) && days <= 30) alerts.push({
      key: "document:" + doc.id, title: doc.title, date: doc.expires_on,
      days, area: "Documento do clube",
    });
  }
  for (const item of criteria) {
    if (!item.due_on || ["complete", "not_applicable"].includes(item.status)) continue;
    const days = certificationDaysUntil(item.due_on, today);
    if (Number.isFinite(days) && days <= 14) alerts.push({
      key: "criterion:" + item.id, title: item.title, date: item.due_on,
      days, area: "Certificação",
    });
  }
  return alerts.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title, "pt-PT"));
}

export function lisbonDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}
