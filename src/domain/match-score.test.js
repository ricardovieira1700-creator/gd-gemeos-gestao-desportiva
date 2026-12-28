import test from "node:test";
import assert from "node:assert/strict";
import { resolveMatchScore } from "./match-score.js";

const match = { status: "live", is_home: true, home_score: 0, away_score: 0 };
test("conta golos e autogolos de acordo com casa e fora", () => {
  const events = ["goal", "goal", "own_goal", "opponent_goal", "assist"].map(event_type => ({event_type}));
  assert.deepEqual(resolveMatchScore(match, events), {home: 2, away: 2, club: 2, opponent: 2});
  assert.deepEqual(resolveMatchScore({...match, is_home: false}, [{event_type:"goal"}]), {home:0, away:1, club:1, opponent:0});
});
test("preserva o resultado final introduzido manualmente sem eventos", () => {
  assert.deepEqual(resolveMatchScore({...match, status:"finished", is_home:false, home_score:1, away_score:3}, []),
    {home:1, away:3, club:3, opponent:1});
});
test("não duplica golos sincronizados e inclui os pendentes", () => {
  assert.deepEqual(resolveMatchScore({...match, status:"finished", home_score:2, away_score:1},
    [{event_type:"goal"}, {event_type:"goal",queuedAt:"2026-12-28T10:00:00Z"}]),
    {home:3, away:1, club:3, opponent:1});
});
