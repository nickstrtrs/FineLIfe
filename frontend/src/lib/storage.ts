// Local storage for this browser only (profile, needs, accessibility, language).
// Every access is wrapped: storage can be blocked (private mode, site data cleared)
// and the app must still work, just without remembering. Kept behind this module so
// it can later move to /api/settings without touching components.
//
// Sensitive answers (study needs) are stored ONLY here and never sent anywhere.

const PREFIX = "finelife:";

function get<T>(key: string, fallback: T, isValid?: (v: unknown) => v is T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return isValid && !isValid(value) ? fallback : (value as T);
  } catch {
    return fallback;
  }
}

function set(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/** "Delete all local data": every FineLife key in this browser. */
function clearAll(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

export const storage = { get, set, remove, clearAll };
