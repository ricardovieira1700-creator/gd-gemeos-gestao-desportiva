/**
 * @typedef {"goal"|"own_goal"|"opponent_goal"|"assist"|"yellow_card"|"red_card"|"substitution"|"note"} MatchEventType
 * @typedef {{minute: string, eventType: MatchEventType, athleteRegistrationId: string, relatedRegistrationId: string}} Correction
 */
const types = new Set(["goal", "own_goal", "opponent_goal", "assist", "yellow_card", "red_card", "substitution", "note"]);

/**
 * Validate and normalize a correction before writing it to the queue or server.
 * @param {Correction} correction
 * @param {Set<string>} calledIds
 */
export function prepareMatchEventCorrection(correction, calledIds) {
  const { eventType } = correction;
  if (!types.has(eventType)) return { error: "Tipo de evento inválido." };
  const minute = Number(correction.minute);
  if (!correction.minute.trim() || !Number.isInteger(minute) || minute < 0 || minute > 300)
    return { error: "Indica um minuto inteiro entre 0 e 300." };
  const needsActor = eventType !== "opponent_goal" && eventType !== "note";
  const actor = needsActor ? correction.athleteRegistrationId || null : null;
  const related = eventType === "substitution" ? correction.relatedRegistrationId || null : null;
  if (needsActor && (!actor || !calledIds.has(actor)))
    return { error: "Seleciona um atleta da convocatória para este evento." };
  if (eventType === "substitution" && (!related || related === actor || !calledIds.has(related)))
    return { error: "Seleciona dois atletas diferentes da convocatória para a substituição." };
  return { changes: { eventType, elapsedSeconds: minute * 60, athleteRegistrationId: actor, relatedRegistrationId: related } };
}
