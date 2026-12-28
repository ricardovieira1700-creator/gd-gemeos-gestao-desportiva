import test from "node:test";
import assert from "node:assert/strict";
import { prepareMatchEventCorrection } from "./match-event-correction.js";
const ids = new Set(["a", "b"]);
const base = { minute: "12", eventType: "goal", athleteRegistrationId: "a", relatedRegistrationId: "b" };
test("limpa associações antigas ao corrigir para golo adversário ou nota", () => {
  for (const eventType of ["opponent_goal", "note"]) {
    assert.deepEqual(prepareMatchEventCorrection({...base,eventType},ids).changes,
      {eventType,elapsedSeconds:720,athleteRegistrationId:null,relatedRegistrationId:null});
  }
});
test("valida convocatória e atletas distintos na substituição", () => {
  assert.ok(prepareMatchEventCorrection({...base,eventType:"substitution",relatedRegistrationId:"a"},ids).error);
  assert.ok(prepareMatchEventCorrection({...base,athleteRegistrationId:"other"},ids).error);
  assert.equal(prepareMatchEventCorrection({...base,eventType:"substitution"},ids).changes.relatedRegistrationId,"b");
});
test("recusa minutos inválidos", () => {
  for (const minute of ["", "-1", "301", "abc", "1.5"]) assert.ok(prepareMatchEventCorrection({...base,minute},ids).error);
});
