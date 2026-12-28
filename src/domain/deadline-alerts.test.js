import test from "node:test";
import assert from "node:assert/strict";
import { deadlineAlerts, lisbonDay } from "./deadline-alerts.js";

test("alerts include overdue and boundary dates, excluding completed requirements", () => {
  const docs = [{id:"a",title:"A",expires_on:"2027-01-30"},{id:"b",title:"B",expires_on:"2027-01-31"}];
  const criteria = [{id:"c",title:"C",due_on:"2026-12-30",status:"pending"},{id:"d",title:"D",due_on:"2027-01-02",status:"complete"},{id:"e",title:"E",due_on:"2027-01-15",status:"pending"}];
  assert.deepEqual(deadlineAlerts(docs, criteria, "2026-12-31").map(x => x.key), ["criterion:c","document:a"]);
});
test("Lisbon date follows local midnight", () => {
  assert.equal(lisbonDay(new Date("2027-06-01T23:30:00Z")), "2027-06-02");
});
