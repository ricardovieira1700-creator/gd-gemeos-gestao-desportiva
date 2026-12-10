import test from "node:test";
import assert from "node:assert/strict";
import { calculatePlayedSeconds, formatPlayedMinutes } from "./minutes.js";

const squad = [
  { athleteId: "a", starter: true },
  { athleteId: "b", starter: false },
  { athleteId: "c", starter: true },
];

test("dá o jogo inteiro a quem foi titular e não saiu", () => {
  assert.deepEqual(calculatePlayedSeconds(squad, [], 90 * 60), {
    a: 90 * 60,
    b: 0,
    c: 90 * 60,
  });
});

test("fecha o tempo de quem sai e inicia o tempo de quem entra", () => {
  const result = calculatePlayedSeconds(
    squad,
    [{ elapsedSeconds: 30 * 60, outgoingAthleteId: "a", incomingAthleteId: "b", sequence: 1 }],
    90 * 60,
  );
  assert.deepEqual(result, { a: 30 * 60, b: 60 * 60, c: 90 * 60 });
});

test("suporta uma reentrada e acumula os dois períodos em campo", () => {
  const result = calculatePlayedSeconds(
    squad,
    [
      { elapsedSeconds: 20 * 60, outgoingAthleteId: "a", incomingAthleteId: "b", sequence: 1 },
      { elapsedSeconds: 60 * 60, outgoingAthleteId: "b", incomingAthleteId: "a", sequence: 2 },
    ],
    90 * 60,
  );
  assert.deepEqual(result, { a: 50 * 60, b: 40 * 60, c: 90 * 60 });
});

test("rejeita substituições impossíveis ou fora do jogo", () => {
  assert.throws(
    () => calculatePlayedSeconds(
      squad,
      [{ elapsedSeconds: 10, outgoingAthleteId: "b", incomingAthleteId: "a", sequence: 1 }],
      90 * 60,
    ),
    /não está em campo/,
  );
  assert.throws(
    () => calculatePlayedSeconds(
      squad,
      [{ elapsedSeconds: 99 * 60, outgoingAthleteId: "a", incomingAthleteId: "b", sequence: 1 }],
      90 * 60,
    ),
    /fora da duração/,
  );
});

test("apresenta minutos completos sem arredondar para cima", () => {
  assert.deepEqual(formatPlayedMinutes(3_599), { seconds: 3_599, minutes: 59 });
});
