import { calculatePlayedSeconds } from "./minutes.js";

/** @typedef {{ id: string, full_name: string, shirt_number: number|null, active: boolean }} Player */
/** @typedef {{ id: string, status: string, is_home: boolean, home_score: number, away_score: number, period_count: number, period_length_minutes: number, actual_duration_seconds: number|null }} Match */
/** @typedef {{ match_id: string, registration_id: string, squad_role: string }} SquadEntry */
/** @typedef {{ match_id: string, sequence_number: number, elapsed_seconds: number, event_type: string, athlete_registration_id: string|null, related_registration_id: string|null }} MatchEvent */
/** @typedef {{ registration_id: string, status: string }} AttendanceEntry */
/** @typedef {{ registration_id: string, technical_rating: number|null, tactical_rating: number|null }} ReviewEntry */
/** @typedef {{ player: Player, appearances: number, starts: number, seconds: number, goals: number, assists: number, yellowCards: number, redCards: number, technicalTotal: number, technicalCount: number, tacticalTotal: number, tacticalCount: number, attended: number, attendanceSessions: number }} PlayerTotals */

/**
 * Derives season totals from the club's match, squad, attendance and review records.
 * @param {Player[]} players
 * @param {Match[]} matches
 * @param {SquadEntry[]} squads
 * @param {MatchEvent[]} events
 * @param {AttendanceEntry[]} attendance
 * @param {ReviewEntry[]} reviews
 */
export function calculateSeasonStatistics(players, matches, squads, events, attendance, reviews) {
  /** @type {Map<string, PlayerTotals>} */
  const rows = new Map(players.map((player) => [player.id, {
    player, appearances: 0, starts: 0, seconds: 0, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
    technicalTotal: 0, technicalCount: 0, tacticalTotal: 0, tacticalCount: 0, attended: 0, attendanceSessions: 0,
  }]));
  const finished = matches.filter((match) => match.status === "finished");
  const finishedIds = new Set(finished.map((match) => match.id));
  let wins = 0, draws = 0, losses = 0, goalsFor = 0, goalsAgainst = 0;

  for (const match of finished) {
    const forUs = match.is_home ? match.home_score : match.away_score;
    const againstUs = match.is_home ? match.away_score : match.home_score;
    goalsFor += forUs;
    goalsAgainst += againstUs;
    if (forUs > againstUs) wins += 1;
    else if (forUs === againstUs) draws += 1;
    else losses += 1;

    const matchSquad = squads.filter((item) => item.match_id === match.id);
    for (const entry of matchSquad) {
      if (entry.squad_role === "starter") {
        const row = rows.get(entry.registration_id);
        if (row) row.starts += 1;
      }
    }
    if (!matchSquad.length) continue;

    const matchEvents = events.filter((item) => item.match_id === match.id);
    const substitutions = matchEvents
      .filter((item) => item.event_type === "substitution")
      .map((item) => ({
        elapsedSeconds: item.elapsed_seconds,
        outgoingAthleteId: item.athlete_registration_id ?? "",
        incomingAthleteId: item.related_registration_id ?? "",
        sequence: item.sequence_number,
      }));
    const duration = match.actual_duration_seconds ?? match.period_count * match.period_length_minutes * 60;
    try {
      const played = calculatePlayedSeconds(
        matchSquad.map((item) => ({ athleteId: item.registration_id, starter: item.squad_role === "starter" })),
        substitutions,
        duration,
      );
      for (const [registrationId, seconds] of Object.entries(played)) {
        const row = rows.get(registrationId);
        if (!row) continue;
        row.seconds += seconds;
        if (seconds > 0) row.appearances += 1;
      }
    } catch { /* Missing or inconsistent substitution data is not reported as minutes. */ }
  }

  for (const event of events) {
    if (!finishedIds.has(event.match_id)) continue;
    const row = event.athlete_registration_id ? rows.get(event.athlete_registration_id) : undefined;
    if (!row) continue;
    if (event.event_type === "goal") row.goals += 1;
    if (event.event_type === "assist") row.assists += 1;
    if (event.event_type === "yellow_card") row.yellowCards += 1;
    if (event.event_type === "red_card") row.redCards += 1;
  }

  for (const review of reviews) {
    const row = rows.get(review.registration_id);
    if (!row) continue;
    if (review.technical_rating !== null && Number.isFinite(Number(review.technical_rating))) {
      row.technicalTotal += Number(review.technical_rating);
      row.technicalCount += 1;
    }
    if (review.tactical_rating !== null && Number.isFinite(Number(review.tactical_rating))) {
      row.tacticalTotal += Number(review.tactical_rating);
      row.tacticalCount += 1;
    }
  }

  let attended = 0, attendanceSessions = 0;
  for (const item of attendance) {
    if (item.status === "pending") continue;
    const row = rows.get(item.registration_id);
    if (!row) continue;
    attendanceSessions += 1;
    row.attendanceSessions += 1;
    if (item.status === "present" || item.status === "conditioned") {
      row.attended += 1;
      attended += 1;
    }
  }

  return {
    played: finished.length, wins, draws, losses, goalsFor, goalsAgainst, attended, attendanceSessions,
    attendanceRate: attendanceSessions ? Math.round(attended / attendanceSessions * 100) : null,
    players: [...rows.values()].sort((a, b) => a.player.full_name.localeCompare(b.player.full_name, "pt-PT")),
  };
}
