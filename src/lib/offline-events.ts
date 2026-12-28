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
const QUEUE_LOCK = "gd-gemeos-match-event-queue";
let localLock: Promise<void> = Promise.resolve();

// Web Locks also serializes tabs. The local fallback covers browsers without it.
function withQueueLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(QUEUE_LOCK, operation);
  }
  const result = localLock.then(operation, operation);
  localLock = result.then(() => undefined, () => undefined);
  return result;
}

async function withQueue<T>(operation: (database: IDBDatabase) => Promise<T>): Promise<T> {
  const database = await openQueue();
  try { return await operation(database); }
  finally { database.close(); }
}

function writeQueue(database: IDBDatabase, operation: (store: IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Não foi possível atualizar a fila offline."));
    transaction.onabort = () => reject(transaction.error ?? new Error("A operação na fila offline foi cancelada."));
    operation(transaction.objectStore(STORE_NAME));
  });
}

function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Este navegador não suporta a fila offline."));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("queuedAt", "queuedAt");
        store.createIndex("matchId", "matchId");
      }
    };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("Não foi possível abrir a fila offline."));
    request.onblocked = () => { blocked = true; reject(new Error("A fila offline está bloqueada noutra janela.")); };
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
  await withQueue(database => writeQueue(database, store => { store.add(saved); }));
  return saved;
}

export async function readQueuedMatchEvents(matchId?: string, ownerId?: string): Promise<OfflineMatchEvent[]> {
  return withQueue(database => new Promise<OfflineMatchEvent[]>((resolve, reject) => {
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
  }));
}

function removeEvent(id: string): Promise<void> {
  return withQueue(database => writeQueue(database, store => { store.delete(id); }));
}

export function removeQueuedMatchEvent(id: string): Promise<void> {
  return withQueueLock(() => removeEvent(id));
}

export async function clearQueuedMatchEvents(): Promise<void> {
  if (!("indexedDB" in window)) return;
  await withQueueLock(() => withQueue(database => writeQueue(database, store => { store.clear(); })));
}

export async function updateQueuedMatchEvent(
  id: string,
  changes: Pick<OfflineMatchEvent, "eventType" | "elapsedSeconds" | "athleteRegistrationId" | "relatedRegistrationId" | "note">,
): Promise<void> {
  await withQueueLock(() => withQueue(database => new Promise<void>((resolve, reject) => {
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
    transaction.onabort = () => reject(transaction.error ?? new Error("A atualização do evento foi cancelada."));
  })));
}

export async function flushQueuedMatchEvents(
  sync: (event: OfflineMatchEvent) => Promise<void>,
  matchId?: string,
  ownerId?: string,
): Promise<number> {
  return withQueueLock(async () => {
    const events = await readQueuedMatchEvents(matchId, ownerId);
    let synced = 0;
    for (const event of events) {
      await sync(event);
      await removeEvent(event.id);
      synced += 1;
    }
    return synced;
  });
}
