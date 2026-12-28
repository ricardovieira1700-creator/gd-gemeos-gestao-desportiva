import test from "node:test";
import assert from "node:assert/strict";
import { isAssociateMember } from "./club-members.js";

test("separa sócios dos registos de atletas sem apagar dados", () => {
  const members = [
    { member_type: "associate", athlete_id: null },
    { member_type: "athlete", athlete_id: "a1" },
    { member_type: "associate", athlete_id: "a2" },
    { member_type: "guardian", athlete_id: null },
  ];
  assert.deepEqual(members.filter(isAssociateMember), [members[0]]);
  assert.equal(members.length, 4);
});
