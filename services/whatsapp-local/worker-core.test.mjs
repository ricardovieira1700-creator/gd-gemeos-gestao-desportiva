import test from "node:test";
import assert from "node:assert/strict";
import { normalizePortuguesePhone, deliverJob } from "./worker-core.mjs";

test("normaliza apenas números móveis portugueses", () => {
  for (const n of ["912 345 678", "+351 912 345 678", "00351912345678"])
    assert.equal(normalizePortuguesePhone(n), "351912345678");
  for (const n of ["123", "+44123456789", "351212345678", "", null])
    assert.equal(normalizePortuguesePhone(n), null);
});
const job = { phone: "912345678", message: "Olá, Ana" };
function dependencies(overrides = {}) {
  const calls = [];
  return { calls, authorize: async () => true, getNumberId: async () => ({ _serialized: "351912345678@c.us" }),
    sendMessage: async (...args) => { calls.push(args); }, ...overrides };
}
test("envia uma única vez após autorização", async () => {
  const d = dependencies();
  assert.equal((await deliverJob(job, d)).status, "sent");
  assert.deepEqual(d.calls, [["351912345678@c.us", "Olá, Ana"]]);
});
test("não envia sem WhatsApp ou autorização", async () => {
  for (const [overrides, status] of [[{getNumberId:async()=>null},"no_whatsapp"],
    [{authorize:async()=>false},"cancelled"],[{authorize:async()=>{throw Error();}},"cancelled"],
    [{getNumberId:async()=>{throw Error();}},"failed"]]) {
    const d = dependencies(overrides);
    assert.equal((await deliverJob(job,d)).status,status);
    assert.equal(d.calls.length,0);
  }
});
test("um erro depois de tentar enviar fica incerto e não é repetido", async () => {
  let attempts=0;
  const d=dependencies({sendMessage:async()=>{attempts++;throw Error();}});
  assert.equal((await deliverJob(job,d)).status,"unknown");
  assert.equal(attempts,1);
});
