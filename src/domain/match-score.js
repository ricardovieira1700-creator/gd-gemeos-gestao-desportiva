/**
 * @typedef {{event_type: string, queuedAt?: string}} ScoreEvent
 * @typedef {{status: string, is_home: boolean, home_score: number, away_score: number}} ScoreMatch
 */

/**
 * Resolve the score shown in the match sheet. Finished games can have a
 * manually entered result without any goal events. Unsynced goals are
 * included until the server has persisted them.
 * @param {ScoreMatch} match
 * @param {ScoreEvent[]} events
 * @param {string} [status]
 * @returns {{home: number, away: number, club: number, opponent: number}}
 */
export function resolveMatchScore(match, events, status = match.status) {
  const relevant = status === "finished" ? events.filter(event => event.queuedAt) : events;
  const clubGoals = relevant.filter(event => event.event_type === "goal").length;
  const opponentGoals = relevant.filter(event => event.event_type === "own_goal" || event.event_type === "opponent_goal").length;
  const storedHome = status === "finished" ? Math.max(0, Number(match.home_score) || 0) : 0;
  const storedAway = status === "finished" ? Math.max(0, Number(match.away_score) || 0) : 0;
  const home = storedHome + (match.is_home ? clubGoals : opponentGoals);
  const away = storedAway + (match.is_home ? opponentGoals : clubGoals);
  return { home, away, club: match.is_home ? home : away, opponent: match.is_home ? away : home };
}
