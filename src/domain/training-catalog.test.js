import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { catalogAges, filterCatalog, catalogToExercise } from "./training-catalog.js";

test("the seven age groups contain 1,000 unique complete exercises", () => {
  const codes = new Set();
  for (const age of catalogAges) {
    const rows = JSON.parse(gunzipSync(readFileSync(new URL("../../public/training-catalog/" + age + ".json.bin", import.meta.url))));
    for (const row of rows) {
      assert.equal(row.escalao, age);
      assert.ok(row.svg.includes("<svg") && row.titulo && row.objetivo);
      assert.ok(!codes.has(row.codigo));
      codes.add(row.codigo);
    }
    const first = rows[0];
    assert.ok(filterCatalog(rows, { query: first.codigo, topic: first.tema }).includes(first));
    assert.deepEqual(filterCatalog(rows, { favorites: true, favoriteIds: [first.codigo] }), [first]);
    const exercise = catalogToExercise(first);
    assert.equal(exercise.title, first.titulo);
    assert.ok(Number(exercise.duration_minutes) > 0);
  }
  assert.equal(codes.size, 1000);
});
