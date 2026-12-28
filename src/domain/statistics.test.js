import assert from "node:assert/strict";
import test from "node:test";
import { calculateSeasonStatistics } from "./statistics.js";

test("calcula resultados, minutos, contribuições e assiduidade só com registos concluídos", () => {
  const players = [
    { id: "p1", full_name: "Ana", shirt_number: 8, active: true },
    { id: "p2", full_name: "Bia", shirt_number: 9, active: false },
    { id: "p3", full_name: "Cris", shirt_number: 10, active: true },
  ];
  const matches = [
    { id: "m1", status: "finished", is_home: true, home_score: 2, away_score: 1, period_count: 2, period_length_minutes: 45, actual_duration_seconds: 5400 },
    { id: "m2", status: "finished", is_home: false, home_score: 2, away_score: 1, period_count: 2, period_length_minutes: 45, actual_duration_seconds: 5400 },
    { id: "m3", status: "scheduled", is_home: true, home_score: 0, away_score: 0, period_count: 2, period_length_minutes: 45, actual_duration_seconds: null },
  ];
  const squads = [
    { match_id: "m1", registration_id: "p1", squad_role: "starter" },
    { match_id: "m1", registration_id: "p2", squad_role: "substitute" },
    { match_id: "m1", registration_id: "p3", squad_role: "called_up" },
  ];
  const events = [
    { match_id: "m1", sequence_number: 1, elapsed_seconds: 1800, event_type: "substitution", athlete_registration_id: "p1", related_registration_id: "p2" },
    { match_id: "m1", sequence_number: 2, elapsed_seconds: 3000, event_type: "goal", athlete_registration_id: "p2", related_registration_id: null },
    { match_id: "m1", sequence_number: 3, elapsed_seconds: 3000, event_type: "assist", athlete_registration_id: "p1", related_registration_id: null },
    { match_id: "m1", sequence_number: 4, elapsed_seconds: 3100, event_type: "yellow_card", athlete_registration_id: "p1", related_registration_id: null },
    { match_id: "m3", sequence_number: 5, elapsed_seconds: 100, event_type: "goal", athlete_registration_id: "p3", related_registration_id: null },
  ];
  const attendance = [
    { registration_id: "p1", status: "present" },
    { registration_id: "p2", status: "injured" },
    { registration_id: "p3", status: "pending" },
  ];
  const reviews = [
    { registration_id: "p1", technical_rating: 8, tactical_rating: 7 },
    { registration_id: "p1", technical_rating: 6, tactical_rating: 9 },
  ];

  const result = calculateSeasonStatistics(players, matches, squads, events, attendance, reviews);
  const ana = result.players.find((row) => row.player.id === "p1");
  const bia = result.players.find((row) => row.player.id === "p2");

  assert.equal(result.played, 2);
  assert.equal(result.wins, 1);
  assert.equal(result.losses, 1);
  assert.equal(result.goalsFor, 3);
  assert.equal(result.goalsAgainst, 3);
  assert.equal(result.attendanceRate, 50);
  assert.equal(ana?.seconds, 1800);
  assert.equal(ana?.appearances, 1);
  assert.equal(ana?.starts, 1);
  assert.equal(ana?.assists, 1);
  assert.equal(ana?.yellowCards, 1);
  assert.equal(ana?.technicalTotal / ana?.technicalCount, 7);
  assert.equal(ana?.tacticalTotal / ana?.tacticalCount, 8);
  assert.equal(bia?.seconds, 3600);
  assert.equal(bia?.goals, 1);
  assert.equal(bia?.attendanceSessions, 1);
  assert.equal(bia?.attended, 0);
});

test("não inventa taxa de assiduidade quando ainda não existem presenças fechadas", () => {
  const result = calculateSeasonStatistics([], [], [], [], [{ registration_id: "p1", status: "pending" }], []);
  assert.equal(result.attendanceRate, null);
  assert.equal(result.attendanceSessions, 0);
});

test("ignora presenças de outras inscrições na taxa da equipa", () => {
  const players = [{ id: "p1", full_name: "Ana", shirt_number: 8, active: true }];
  const result = calculateSeasonStatistics(players, [], [], [], [
    { registration_id: "p1", status: "present" },
    { registration_id: "other", status: "unexcused_absence" },
  ], []);
  assert.equal(result.attendanceSessions, 1);
  assert.equal(result.attendanceRate, 100);
});

test("não atribui minutos quando a substituição está incompleta ou a duração é zero", () => {
  const players = [{ id: "p1", full_name: "Ana", shirt_number: 8, active: true }];
  const match = { id: "m1", status: "finished", is_home: true, home_score: 0, away_score: 0, period_count: 2, period_length_minutes: 45, actual_duration_seconds: 5400 };
  const squad = [{ match_id: "m1", registration_id: "p1", squad_role: "starter" }];
  const badSub = [{ match_id: "m1", sequence_number: 1, elapsed_seconds: 600, event_type: "substitution", athlete_registration_id: "p1", related_registration_id: null }];
  assert.equal(calculateSeasonStatistics(players, [match], squad, badSub, [], []).players[0].seconds, 0);
  assert.equal(calculateSeasonStatistics(players, [{ ...match, actual_duration_seconds: 0 }], squad, [], [], []).players[0].seconds, 0);
});
