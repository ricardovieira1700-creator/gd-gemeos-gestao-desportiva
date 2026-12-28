import test from "node:test";
import assert from "node:assert/strict";
import { shiftCalendarDay, clubAgendaWindow, inClubAgendaWindow } from "./club-dashboard-dates.js";

test("desloca datas sem depender do fuso do dispositivo", () => {
  assert.equal(shiftCalendarDay("2026-12-28", 7), "2027-01-04");
  assert.equal(shiftCalendarDay("2028-02-28", 1), "2028-02-29");
});
test("agenda usa dias de Lisboa durante a hora de verão", () => {
  const window = clubAgendaWindow("2026-07-01");
  assert.equal(inClubAgendaWindow("2026-06-30T23:15:00Z", window), true);
  assert.equal(inClubAgendaWindow("2026-07-07T23:15:00Z", window), false);
  assert.equal(inClubAgendaWindow("invalid", window), false);
});
