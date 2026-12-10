/**
 * @typedef {{ athleteId: string, starter: boolean }} MatchStarter
 * @typedef {{ elapsedSeconds: number, outgoingAthleteId: string, incomingAthleteId: string, sequence: number }} Substitution
 */

/**
 * @param {MatchStarter[]} squad
 * @param {Substitution[]} substitutions
 * @param {number} matchDurationSeconds
 * @returns {Record<string, number>}
 */
export function calculatePlayedSeconds(squad, substitutions, matchDurationSeconds) {
  if (!Number.isInteger(matchDurationSeconds) || matchDurationSeconds <= 0) {
    throw new Error("A duração do jogo tem de ser um número positivo de segundos.");
  }

  const athleteIds = new Set(squad.map((player) => player.athleteId));
  if (athleteIds.size !== squad.length) {
    throw new Error("A convocatória contém atletas duplicados.");
  }

  const activeSince = new Map();
  const playedSeconds = new Map();

  for (const player of squad) {
    if (player.starter) activeSince.set(player.athleteId, 0);
    playedSeconds.set(player.athleteId, 0);
  }

  const events = [...substitutions].sort(
    (left, right) => left.elapsedSeconds - right.elapsedSeconds || left.sequence - right.sequence,
  );

  for (const event of events) {
    if (
      !Number.isInteger(event.elapsedSeconds) ||
      event.elapsedSeconds < 0 ||
      event.elapsedSeconds > matchDurationSeconds
    ) {
      throw new Error("Uma substituição tem um minuto fora da duração do jogo.");
    }
    if (event.outgoingAthleteId === event.incomingAthleteId) {
      throw new Error("A substituição tem de envolver dois atletas diferentes.");
    }
    if (!athleteIds.has(event.outgoingAthleteId) || !athleteIds.has(event.incomingAthleteId)) {
      throw new Error("Os atletas da substituição têm de pertencer à convocatória.");
    }

    const start = activeSince.get(event.outgoingAthleteId);
    if (start === undefined) {
      throw new Error("O atleta que sai não está em campo.");
    }
    if (activeSince.has(event.incomingAthleteId)) {
      throw new Error("O atleta que entra já está em campo.");
    }

    playedSeconds.set(
      event.outgoingAthleteId,
      (playedSeconds.get(event.outgoingAthleteId) ?? 0) + event.elapsedSeconds - start,
    );
    activeSince.delete(event.outgoingAthleteId);
    activeSince.set(event.incomingAthleteId, event.elapsedSeconds);
  }

  for (const [athleteId, start] of activeSince) {
    playedSeconds.set(
      athleteId,
      (playedSeconds.get(athleteId) ?? 0) + matchDurationSeconds - start,
    );
  }

  return Object.fromEntries(playedSeconds);
}

/**
 * @param {number} seconds
 * @returns {{ seconds: number, minutes: number }}
 */
export function formatPlayedMinutes(seconds) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  return {
    seconds: safeSeconds,
    minutes: Math.floor(safeSeconds / 60),
  };
}
