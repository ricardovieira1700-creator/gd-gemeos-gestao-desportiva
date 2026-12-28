import test from "node:test";
import assert from "node:assert/strict";
import { marketingScore, marketingTemplate, marketingGame } from "./marketing-editor.js";

test("scores stay within the editable range", () => {
  assert.equal(marketingScore(-4), "0");
  assert.equal(marketingScore(101), "99");
  assert.equal(marketingScore("3.9"), "3");
  assert.equal(marketingScore("invalid"), "0");
});

test("saved backgrounds take precedence and labels ignore accents", () => {
  const templates = [{ id: "1", name: "Resultado final" }, { id: "2", name: "Publicação" }];
  assert.equal(marketingTemplate(templates, "2", "Resultado final").id, "2");
  assert.equal(marketingTemplate(templates, "missing", "Publicacao").id, "2");
  assert.equal(marketingTemplate(templates, "missing", "Golo"), null);
});

test("quick publishing prefers live and upcoming matches", () => {
  const games = [
    { id: "future", status: "scheduled", kickoff_at: "2027-01-10T12:00:00Z" },
    { id: "next", status: "scheduled", kickoff_at: "2027-01-01T12:00:00Z" },
    { id: "old", status: "finished", kickoff_at: "2026-12-20T12:00:00Z" }
  ];
  assert.equal(marketingGame(games, Date.parse("2026-12-28T00:00:00Z")).id, "next");
  assert.equal(marketingGame([{ ...games[0], status: "live" }, ...games.slice(1)]).id, "future");
  assert.equal(marketingGame([]), null);
});
