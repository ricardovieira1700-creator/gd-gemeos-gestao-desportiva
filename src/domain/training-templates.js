// Only planning fields may be copied into a new session. Execution and
// attendance data never belong in a reusable template.
export const templatePlanFields = [
  "duration_total_minutes", "materials", "technical_tactical_objective",
  "physical_objective", "psychosocial_objective", "initial_duration_minutes",
  "initial_description", "initial_space", "initial_rules",
  "final_duration_minutes", "final_description",
];
export const templateExerciseFields = [
  "title", "duration_minutes", "description", "spatial_organization", "variants",
  "diagram_path", "phase", "category", "objective", "success_criteria",
  "repetitions", "athlete_count", "board_data",
];
/** @param {Record<string, unknown>} source @param {string[]} fields */
export function pickTemplateFields(source, fields) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]));
}
