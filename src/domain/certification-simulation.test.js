import test from "node:test";
import assert from "node:assert/strict";
import { certificationSimulation } from "./certification-simulation.js";

const areas = [{ title: "Plano", maximum: 7 }, { title: "Formação", maximum: 18 }];
const criteria = [
  { category: "Área de avaliação", title: "Critério 1 · Plano", status: "complete", points: 6, target_stars: 3, mandatory: false },
  { category: "Área de avaliação", title: "Critério 2 · Formação", status: "pending", points: 10, target_stars: 3, mandatory: false },
  { category: "Acesso", title: "Quatro equipas", status: "pending", points: 0, target_stars: 3, mandatory: true },
  { category: "Acesso", title: "Sénior", status: "pending", points: 0, target_stars: 4, mandatory: true },
];

test("projeta valores temporários e mantém os registos intactos", () => {
  const result = certificationSimulation(areas, criteria, { 1: "12.5" }, 3);
  assert.equal(result.current, 6);
  assert.equal(result.projected, 18.5);
  assert.equal(result.projectedGap, 31.5);
  assert.equal(criteria[1].status, "pending");
});

test("rejeita valores vazios e acima do máximo", () => {
  assert.equal(certificationSimulation(areas, criteria, { 0: "" }, 3).projected, null);
  assert.equal(certificationSimulation(areas, criteria, { 1: "19" }, 3).projected, null);
});

test("distingue os requisitos de acesso de cada objetivo", () => {
  assert.equal(certificationSimulation(areas, criteria, {}, 3).accessPending, 1);
  const four = certificationSimulation(areas, criteria, {}, 4);
  assert.equal(four.accessPending, 1);
  assert.equal(four.threshold, 80);
});
