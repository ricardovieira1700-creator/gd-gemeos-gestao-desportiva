const CACHE_VERSION = 1;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

type CacheEnvelope<T> = {
  version: typeof CACHE_VERSION;
  expiresAt: number;
  value: T;
};

export function readLocalCache<T>(key: string): T | null {
  try {
    const saved = window.localStorage.getItem(key);
    if (!saved) return null;

    const cached = JSON.parse(saved) as Partial<CacheEnvelope<T>>;
    if (cached.version !== CACHE_VERSION || typeof cached.expiresAt !== "number" || cached.expiresAt <= Date.now()) {
      window.localStorage.removeItem(key);
      return null;
    }
    return cached.value ?? null;
  } catch {
    try { window.localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
    return null;
  }
}

export function writeLocalCache<T>(key: string, value: T): void {
  try {
    const cached: CacheEnvelope<T> = {
      version: CACHE_VERSION,
      expiresAt: Date.now() + CACHE_TTL_MS,
      value,
    };
    window.localStorage.setItem(key, JSON.stringify(cached));
  } catch {
    // The online workflow still works if browser storage is unavailable or full.
  }
}

export function removeLocalCache(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
}

export function clearLocalCache(): boolean {
  try {
    const appKeys = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
      .filter((key): key is string => key?.startsWith("gd-") ?? false);
    for (const key of appKeys) window.localStorage.removeItem(key);
    return true;
  } catch {
    // Logout still proceeds if browser storage is unavailable.
    return false;
  }
}
