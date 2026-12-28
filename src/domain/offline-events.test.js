import test from "node:test";
import assert from "node:assert/strict";
import { queueMatchEvent, readQueuedMatchEvents, flushQueuedMatchEvents, updateQueuedMatchEvent } from "../lib/offline-events.ts";

// Small IndexedDB stand-in for queue ordering and failure tests.
function installQueue() {
  const rows = new Map();
  const request = result => {
    const req = { result };
    setImmediate(() => req.onsuccess?.());
    return req;
  };
  const database = {
    close() {},
    transaction() {
      const tx = {};
      const store = {
        add: row => rows.set(row.id, row), put: row => rows.set(row.id, row),
        delete: id => rows.delete(id), clear: () => rows.clear(),
        get: id => request(rows.get(id)),
        index: name => ({ getAll: value => request([...rows.values()].filter(row => value === undefined || row[name] === value)) }),
      };
      tx.objectStore = () => store;
      setImmediate(() => setImmediate(() => tx.oncomplete?.()));
      return tx;
    },
  };
  const indexedDB = { open() { const req = { result: database }; setImmediate(() => req.onsuccess?.()); return req; } };
  Object.defineProperty(globalThis, "window", { value: { indexedDB }, configurable: true });
  Object.defineProperty(globalThis, "indexedDB", { value: indexedDB, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  return rows;
}

const event = { ownerId: "owner", matchId: "match", eventType: "goal", elapsedSeconds: 60,
  athleteRegistrationId: "player", relatedRegistrationId: null, note: null };

test("duas sincronizações simultâneas enviam cada evento uma só vez", async () => {
  installQueue();
  const saved = await queueMatchEvent(event);
  const sent = [];
  const sync = async row => { sent.push(row.id); await new Promise(resolve => setImmediate(resolve)); };
  const counts = await Promise.all([flushQueuedMatchEvents(sync, "match", "owner"), flushQueuedMatchEvents(sync, "match", "owner")]);
  assert.deepEqual(counts, [1, 0]);
  assert.deepEqual(sent, [saved.id]);
  assert.deepEqual(await readQueuedMatchEvents("match", "owner"), []);
});

test("uma falha conserva o evento e permite corrigir antes de repetir", async () => {
  installQueue();
  const saved = await queueMatchEvent(event);
  await assert.rejects(flushQueuedMatchEvents(async () => { throw new Error("offline"); }, "match", "owner"));
  await updateQueuedMatchEvent(saved.id, { ...event, eventType: "assist", elapsedSeconds: 120 });
  const [updated] = await readQueuedMatchEvents("match", "owner");
  assert.equal(updated.eventType, "assist");
  assert.equal(updated.elapsedSeconds, 120);
  assert.equal(await flushQueuedMatchEvents(async () => {}, "match", "owner"), 1);
});
