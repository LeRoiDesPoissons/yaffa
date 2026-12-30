import type { Store } from '../store';

/**
 * Contract that any custom storage backend must implement to work with `Store.enableLocalSync()`.
 * Supports both synchronous (e.g. `localStorage`, in-memory) and asynchronous (e.g. IndexedDB, File System) backends.
 */
export interface StoreStorageAdapter {
  /** Reads a serialized string by `key`, or `null` if not found. */
  getItem(key: string): string | null | Promise<string | null>;
  /** Writes a serialized string under `key`. */
  setItem(key: string, value: string): void | Promise<void>;
  /** Removes the stored entry for `key`. */
  removeItem(key: string): void | Promise<void>;
}

export type BuiltInStorageType = 'localStorage' | 'sessionStorage';

export interface LocalSyncOptions<S> {
  /** Storage key under which the store state is persisted. */
  key: string;
  /** Built-in browser storage (`'localStorage'` | `'sessionStorage'`) or a custom {@link StoreStorageAdapter}. */
  storage: BuiltInStorageType | StoreStorageAdapter;
  /** Optional list of top-level state keys to persist (persists entire state if omitted). */
  pick?: Array<keyof S>;
  /**
   * Controls whether persisted state is restored on startup (defaults to `true`).
   * Pass a predicate `(persisted, current) => boolean` for conditional restore.
   */
  restore?: boolean | ((persisted: Partial<S>, current: S) => boolean);
  /** Custom merge function when restoring persisted state (defaults to shallow merge `{ ...current, ...persisted }`). */
  merge?: (current: S, persisted: Partial<S>) => S;
  /**
   * Controls when state is written to storage (defaults to `'change'`):
   * - `'change'`: write on every state change.
   * - `'unmount'`: write only when a connected component unmounts.
   * - `(next, prev) => boolean`: write only when the predicate returns `true`.
   */
  syncOn?: 'change' | 'unmount' | ((next: S, prev: S) => boolean);
  /** Optional debounce delay in milliseconds for `'change'` / conditional syncs. */
  debounceMs?: number;
  /** Wipes persisted storage when the last connected component unmounts. */
  wipeOnUnmount?: boolean;
  /** Wipes persisted storage whenever this predicate returns `true` after a state transition. */
  wipeWhen?: (state: S) => boolean;
  /**
   * Time-to-live in milliseconds since last usage (`updatedAt`).
   * If expired on restore, the entry is automatically wiped and not restored.
   */
  ttlMs?: number;
  /** Optional pretty-print indentation for JSON serialization (e.g. `2`). */
  jsonIndent?: number;
}

export interface LocalSyncHandle {
  /** Immediately writes the current store state to storage. */
  syncNow(): Promise<void>;
  /** Attempts to restore state from storage (respecting `ttlMs` and `restore` predicate). */
  restoreNow(): Promise<boolean>;
  /** Removes the persisted entry from storage. */
  wipe(): Promise<void>;
  /** Serializes the current (picked) store state as a JSON string. */
  toJson(): string;
  /** Stops syncing and detaches all listeners/timers. */
  stop(): void;
}

interface PersistedEnvelope<T> {
  updatedAt: number;
  state: T;
}

function resolveAdapter(storage: BuiltInStorageType | StoreStorageAdapter): StoreStorageAdapter | null {
  if (typeof storage !== 'string') return storage;
  try {
    if (storage === 'localStorage' && typeof localStorage !== 'undefined') return localStorage;
    if (storage === 'sessionStorage' && typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    return null;
  }
  return null;
}

/**
 * Connects a Yaffa `Store` to `localStorage`, `sessionStorage`, JSON serialization,
 * or any custom {@link StoreStorageAdapter} with conditional restore, fine-grained sync triggers,
 * and automatic wipe policies (unmount, condition, or TTL).
 */
export function attachStoreLocalSync<S>(
  store: Store<S, any>,
  options: LocalSyncOptions<S>
): LocalSyncHandle {
  const adapter = resolveAdapter(options.storage);
  const syncOn = options.syncOn ?? 'change';
  const restoreOpt = options.restore ?? true;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let isRestoring = false;

  const pickState = (state: S): Partial<S> => {
    if (!options.pick || options.pick.length === 0) return state as Partial<S>;
    const out: Partial<S> = {};
    for (const k of options.pick) {
      out[k] = state[k];
    }
    return out;
  };

  const toJson = (): string =>
    JSON.stringify(pickState(store.getState()), null, options.jsonIndent);

  const wipe = async (): Promise<void> => {
    if (!adapter) return;
    try {
      await adapter.removeItem(options.key);
    } catch (err) {
      console.warn(`[yaffa/store] Failed to wipe localSync key "${options.key}":`, err);
    }
  };

  const syncNow = async (): Promise<void> => {
    if (!adapter || stopped) return;
    try {
      const envelope: PersistedEnvelope<Partial<S>> = {
        updatedAt: Date.now(),
        state: pickState(store.getState()),
      };
      await adapter.setItem(options.key, JSON.stringify(envelope, null, options.jsonIndent));
    } catch (err) {
      console.warn(`[yaffa/store] Failed to persist localSync key "${options.key}":`, err);
    }
  };

  const scheduleSync = () => {
    if (options.debounceMs && options.debounceMs > 0) {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void syncNow();
      }, options.debounceMs);
    } else {
      void syncNow();
    }
  };

  let stateRevision = 0;

  const restoreNow = async (): Promise<boolean> => {
    if (!adapter || restoreOpt === false) return false;
    const revAtStart = stateRevision;
    try {
      const raw = await adapter.getItem(options.key);
      if (stopped || stateRevision !== revAtStart) return false;
      if (!raw) return false;
      const parsed = JSON.parse(raw) as PersistedEnvelope<Partial<S>>;
      if (!parsed || typeof parsed !== 'object' || !('state' in parsed)) return false;

      if (options.ttlMs !== undefined) {
        if (
          typeof parsed.updatedAt !== 'number' ||
          !Number.isFinite(parsed.updatedAt) ||
          Date.now() - parsed.updatedAt > options.ttlMs
        ) {
          await wipe();
          return false;
        }
      }

      const current = store.getState();
      if (!parsed.state || typeof parsed.state !== 'object') return false;
      const rawPersisted = parsed.state as Record<string, unknown>;
      const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
      const allowedKeys = options.pick && options.pick.length > 0 ? new Set<string>(options.pick as string[]) : null;
      const sanitizedState: Partial<S> = {};
      for (const k of Object.keys(rawPersisted)) {
        if (forbidden.has(k)) continue;
        if (allowedKeys && !allowedKeys.has(k)) continue;
        (sanitizedState as Record<string, unknown>)[k] = rawPersisted[k];
      }

      if (typeof restoreOpt === 'function' && !restoreOpt(sanitizedState, current)) {
        return false;
      }

      const merged = options.merge
        ? options.merge(current, sanitizedState)
        : ({ ...(current as object), ...(sanitizedState as object) } as S);
      isRestoring = true;
      try {
        store.replaceState(merged);
      } finally {
        isRestoring = false;
      }
      return true;
    } catch {
      return false;
    }
  };

  // Trigger initial restore (sync adapters complete immediately before returning)
  if (restoreOpt !== false) {
    void restoreNow();
  }

  const unsubStore = store.subscribe((next, prev) => {
    if (stopped || isRestoring) return;
    stateRevision++;
    if (options.wipeWhen?.(next)) {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      void wipe();
      return;
    }

    if (syncOn === 'change') {
      scheduleSync();
    } else if (typeof syncOn === 'function' && syncOn(next, prev)) {
      scheduleSync();
    }
  });

  const unsubDisconnect = store.onComponentDisconnect(remainingCount => {
    if (stopped) return;
    if (options.wipeOnUnmount && remainingCount === 0) {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      void wipe();
      return;
    }
    if (syncOn === 'unmount') {
      void syncNow();
    }
  });

  return {
    syncNow,
    restoreNow,
    wipe,
    toJson,
    stop() {
      stopped = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      unsubStore();
      unsubDisconnect();
    },
  };
}
