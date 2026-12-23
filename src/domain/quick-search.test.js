import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSearch, canCallPlayer } from "./quick-search.js";

test("pesquisa ignora acentos e espaços exteriores", () => {
  assert.equal(normalizeSearch("  Gémeos SUB-17 "), "gemeos sub-17");
  assert.equal(normalizeSearch("João"), normalizeSearch("Joao"));
});
test("convocatória rápida exclui atletas indisponíveis", () => {
  assert.equal(canCallPlayer(null), false);
  assert.equal(canCallPlayer({ injured: true }), false);
  assert.equal(canCallPlayer({ availability: { status: "unavailable" } }), false);
  assert.equal(canCallPlayer({ availability: { status: "available" } }), true);
});
