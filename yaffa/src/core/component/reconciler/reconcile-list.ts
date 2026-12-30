import { KeyedPoolEntry } from "../types";

const dupKeyTables = new WeakMap<Map<unknown, KeyedPoolEntry>, Map<unknown, Map<number, symbol>>>();

function getDuplicateKey(
  pool: Map<unknown, KeyedPoolEntry>,
  rawKey: unknown,
  occurrence: number
): symbol {
  let byRaw = dupKeyTables.get(pool);
  if (!byRaw) {
    byRaw = new Map();
    dupKeyTables.set(pool, byRaw);
  }
  let byOcc = byRaw.get(rawKey);
  if (!byOcc) {
    byOcc = new Map();
    byRaw.set(rawKey, byOcc);
  }
  let sym = byOcc.get(occurrence);
  if (!sym) {
    sym = Symbol('yaffa.dupKey');
    byOcc.set(occurrence, sym);
  }
  return sym;
}

export function __reconcileList<T>(
  pools: Map<string, Map<unknown, KeyedPoolEntry>>,
  poolId: string,
  anchor: Comment,
  items: Iterable<T>,
  keyFn: (item: T, index: number) => unknown,
  createFn: (item: T, index: number) => KeyedPoolEntry<T>
) {
  let pool = pools.get(poolId) as Map<unknown, KeyedPoolEntry<T>> | undefined;
  if (!pool) {
    pool = new Map();
    pools.set(poolId, pool as Map<unknown, KeyedPoolEntry>);
  }

  const list = !items ? [] : Array.isArray(items) ? items : Array.from(items);
  const rawKeys = list.map(keyFn);
  const seenCounts = new Map<unknown, number>();
  let hasDuplicates = false;
  const keys = rawKeys.map(rawKey => {
    const count = seenCounts.get(rawKey) ?? 0;
    seenCounts.set(rawKey, count + 1);
    if (count === 0) return rawKey;
    hasDuplicates = true;
    return getDuplicateKey(pool!, rawKey, count);
  });

  if (hasDuplicates) {
    console.warn(`[yaffa/for] Duplicate key detected in *for loop (${poolId}). Ensure trackBy returns unique keys.`);
    const byRaw = dupKeyTables.get(pool);
    if (byRaw) {
      for (const [rawKey, byOcc] of byRaw.entries()) {
        const currentCount = seenCounts.get(rawKey) ?? 0;
        if (currentCount <= 1) {
          byRaw.delete(rawKey);
        } else {
          for (const occ of byOcc.keys()) {
            if (occ >= currentCount) byOcc.delete(occ);
          }
        }
      }
    }
  } else {
    dupKeyTables.delete(pool);
  }

  const nextKeys = new Set(keys);

  for (const [key, entry] of pool.entries()) {
    if (!nextKeys.has(key)) {
      try {
        entry.cleanup?.();
      } catch {
        // Ensure DOM removal and remaining reconciliation proceed
      }
      entry.el.parentNode?.removeChild(entry.el);
      pool.delete(key);
    }
  }

  let prevNode: ChildNode = anchor;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const key = keys[i];
    let entry = pool.get(key);

    if (!entry) {
      entry = createFn(item, i);
      pool.set(key, entry);
    }
    entry.update(item, i);

    if (prevNode.nextSibling !== entry.el) {
      prevNode.parentNode?.insertBefore(entry.el, prevNode.nextSibling);
    }
    prevNode = entry.el;
  }
}
