// Reference timetables are expressed in Portugal's local time.
export function scheduleMatchesTeam(scheduleName, teamName) {
  const normalize = value => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const schedule = normalize(scheduleName);
  const team = normalize(teamName);
  if (schedule === "guarda-redes") return /guarda[ -]?redes/.test(team);
  const age = schedule.match(/sub[ -]?(\d+)\b(?:\s+([a-z])\b)?/);
  const teamAge = team.match(/sub[ -]?(\d+)\b(?:\s+([a-z])\b)?/);
  return Boolean(age && teamAge && age[1] === teamAge[1] && (age[2] ?? "") === (teamAge[2] ?? ""));
}

export function nextLisbonTraining(weekday, time, now = new Date()) {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const parts = date => Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date).filter(p => p.type !== "literal").map(p => [p.type, Number(p.value)]));
  const local = parts(now);
  const day = new Date(Date.UTC(local.year, local.month - 1, local.day));
  day.setUTCDate(day.getUTCDate() + (weekday - (day.getUTCDay() + 6) % 7 + 7) % 7);
  const [hours, minutes] = time.split(":").map(Number);
  function resolve() {
    const target = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hours, minutes);
    let instant = target;
    for (let i = 0; i < 3; i++) {
      const p = parts(new Date(instant));
      const observed = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
      instant += target - observed;
    }
    return instant;
  }
  let instant = resolve();
  if (instant <= now.getTime()) { day.setUTCDate(day.getUTCDate() + 7); instant = resolve(); }
  return new Date(instant).toISOString();
}
