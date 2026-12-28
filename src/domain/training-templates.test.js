import test from "node:test";
import assert from "node:assert/strict";
import { pickTemplateFields, templatePlanFields, templateExerciseFields } from "./training-templates.js";

test("reutiliza apenas planeamento e exclui dados da sessão e atletas", () => {
  const plan = { duration_total_minutes: 90, materials: ["Bolas"], initial_description: "Ativação",
    id: "original", starts_at: "2026-01-01", athlete_feedback: "privado",
    post_training_notes: "privado", execution_notes: "privado", attendance: ["atleta"] };
  assert.deepEqual(pickTemplateFields(plan, templatePlanFields), {
    duration_total_minutes: 90, materials: ["Bolas"], initial_description: "Ativação",
  });
  const exercise = { id: "old", title: "Rondo", duration_minutes: 10,
    actual_notes: "privado", actual_duration_minutes: 9, library_exercise_id: "old", diagram_path: "library/club/file" };
  assert.deepEqual(pickTemplateFields(exercise, templateExerciseFields), {
    title: "Rondo", duration_minutes: 10, diagram_path: "library/club/file",
  });
});
