export type OfflineMatchEvent = {
  id: string;
  ownerId: string;
  matchId: string;
  eventType: "goal" | "own_goal" | "opponent_goal" | "assist" | "yellow_card" | "red_card" | "substitution" | "note";
  elapsedSeconds: number;
  athleteRegistrationId: string | null;
  relatedRegistrationId: string | null;
  note: string | null;
  queuedAt: string;
};

const DATABASE_NAME = "gd-gemeos-offline";
const STORE_NAME = "match-events";

function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Este navegador não suporta a fila offline."));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("queuedAt", "queuedAt");
        store.createIndex("matchId", "matchId");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Não foi possível abrir a fila offline."));
  });
}

export async function queueMatchEvent(
  event: Omit<OfflineMatchEvent, "id" | "queuedAt">,
): Promise<OfflineMatchEvent> {
  const saved: OfflineMatchEvent = {
    ...event,
    id: crypto.randomUUID(),
    queuedAt: new Date().toISOString(),
  };
  const database = await openQueue();

  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).add(saved);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Não foi possível guardar o evento."));
  });
  database.close();
  return saved;
}

export async function readQueuedMatchEvents(matchId?: string, ownerId?: string): Promise<OfflineMatchEvent[]> {
  const database = await openQueue();
  const events = await new Promise<OfflineMatchEvent[]>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = matchId
      ? store.index("matchId").getAll(matchId)
      : store.index("queuedAt").getAll();
    request.onsuccess = () =>
      resolve(
        (request.result as OfflineMatchEvent[])
          .filter((event) => !ownerId || event.ownerId === ownerId)
          .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)),
      );
    request.onerror = () => reject(request.error ?? new Error("Não foi possível ler a fila offline."));
  });
  database.close();
  return events;
}

export async function removeQueuedMatchEvent(id: string): Promise<void> {
  const database = await openQueue();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Não foi possível sincronizar o evento."));
  });
  database.close();
}

export async function clearQueuedMatchEvents(): Promise<void> {
  if (!("indexedDB" in window)) return;
  const database = await openQueue();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Não foi possível limpar os eventos offline."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Não foi possível limpar os eventos offline."));
    });
  } finally {
    database.close();
  }
}

export async function updateQueuedMatchEvent(
  id: string,
  changes: Pick<OfflineMatchEvent, "eventType" | "elapsedSeconds" | "athleteRegistrationId" | "relatedRegistrationId" | "note">,
): Promise<void> {
  const database = await openQueue();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) { reject(new Error("O evento já não está na fila offline.")); return; }
      store.put({ ...request.result, ...changes });
    };
    request.onerror = () => reject(request.error ?? new Error("Não foi possível ler o evento."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Não foi possível atualizar o evento."));
  });
  database.close();
}

export async function flushQueuedMatchEvents(
  sync: (event: OfflineMatchEvent) => Promise<void>,
  matchId?: string,
  ownerId?: string,
): Promise<number> {
  const events = await readQueuedMatchEvents(matchId, ownerId);
  let synced = 0;
  for (const event of events) {
    await sync(event);
    await removeQueuedMatchEvent(event.id);
    synced += 1;
  }
  return synced;
}
