/** STORAGE (port): where bytes live, keyed by string. Knows keys and strings, never what a
 *  driver or a preference is. */
//
// The one storage abstraction the repositories are built on.
//
// A repository does not know whether it is talking to a browser or to a test: it is handed a
// KeyValueStorage and asks it for strings. `localStorage` is one implementation and an
// in-memory map is another, which is what lets My Drivers, favourites and the PR repo be
// exercised without a DOM.

import type {StoragePrefix} from './storagePrefix.js';

interface StorageSetFailure {
  readonly error: unknown;
}

export interface KeyValueStorage {
  /** Use throwOnError when an inaccessible key must be distinguished from an absent key. */
  get(key: string, onError?: 'throwOnError'): string | null;
  /** Return the storage error if the value could not be written. */
  set(key: string, value: string): StorageSetFailure | void;
  remove(key: string): void;
  /** Call `onChange` whenever ANOTHER tab changes `key` — never for this tab's own writes, and
   *  never for a write that leaves the value as it was. Returns the call that stops it. */
  watch(key: string, onChange: () => void): () => void;
}

/** A storage that can also say which keys it holds — what a whole-store backup, the storage log
 *  and the layout check need. Repos need only `KeyValueStorage`. */
export interface ListableStorage extends KeyValueStorage {
  /** Every key held, in no particular order. */
  keys(): string[];
}

/**
 * The browser's own storage, under `prefix`. Every call is guarded: storage can be disabled by the user or
 * full, and neither is a reason for the app to stop — a preference that cannot be written is
 * a preference that does not persist, not a crash.
 */
export function createLocalStorage(prefix: StoragePrefix): ListableStorage {
  return createWebStorage(() => localStorage, prefix);
}

/** This tab's own storage, under `prefix`: it lasts while the tab is open, and no other tab sees
 *  it. Guarded as `createLocalStorage` is. */
export function createSessionStorage(prefix: StoragePrefix): ListableStorage {
  return createWebStorage(() => sessionStorage, prefix);
}

/** `area` is read inside every guard: merely touching a disabled browser store throws. */
function createWebStorage(area: () => Storage, prefix: StoragePrefix): ListableStorage {
  return {
    keys() {
      try { return Object.keys(area()).flatMap(stored => prefix.own(stored) ?? []); } catch { return []; }
    },
    get(key, onError) {
      try { return area().getItem(prefix.stored(key)); }
      catch (error) {
        if (onError === 'throwOnError') throw error;
        return null;
      }
    },
    set(key, value) {
      try { area().setItem(prefix.stored(key), value); }
      catch (error) { return {error}; }
      return undefined;
    },
    remove(key) { try { area().removeItem(prefix.stored(key)); } catch { /* disabled */ } },
    watch(key, onChange) {
      // The browser raises `storage` in every OTHER tab of the origin, and only when the value
      // actually changed. A null key is a whole-storage clear.
      const listener = (event: StorageEvent) => { if (event.key === prefix.stored(key) || event.key === null) onChange(); };
      window.addEventListener('storage', listener);
      return () => window.removeEventListener('storage', listener);
    },
  };
}

/** Storage shared by several tabs with no browser behind it — what a test injects to play more
 *  than one tab. Each `tab()` behaves as the browser's storage does in one tab. */
export interface SharedMemoryStorage {
  tab(): ListableStorage;
}

export function createSharedMemoryStorage(initial: Record<string, string> = {}): SharedMemoryStorage {
  const map = new Map<string, string>(Object.entries(initial));
  const watchers = new Set<{tab: KeyValueStorage; key: string; onChange: () => void}>();
  function changed(writer: KeyValueStorage, key: string): void {
    for (const w of [...watchers]) if (w.tab !== writer && w.key === key) w.onChange();
  }
  return {
    tab() {
      const tab: ListableStorage = {
        keys() { return [...map.keys()]; },
        get(key) { return map.get(key) ?? null; },
        set(key, value) {
          if (map.get(key) === value) return;
          map.set(key, value);
          changed(tab, key);
        },
        remove(key) {
          if (!map.delete(key)) return;
          changed(tab, key);
        },
        watch(key, onChange) {
          const watcher = {tab, key, onChange};
          watchers.add(watcher);
          return () => { watchers.delete(watcher); };
        },
      };
      return tab;
    },
  };
}

/** An equivalent storage with no browser behind it, and no other tab — what a test injects. */
export function createMemoryStorage(initial: Record<string, string> = {}): ListableStorage {
  return createSharedMemoryStorage(initial).tab();
}
