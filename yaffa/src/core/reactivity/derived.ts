import {
  cleanupSubscriber,
  notifySubscribers,
  reactiveContext,
  setSubscribersEmptyHook,
  Subscriber,
  trackSubscriber
} from "./reactive-context";
import { ReadonlyRef } from "./types";

/**
 * Creates a lazily evaluated, memoized reactive value derived from other `ref()` or `derived()` values.
 *
 * @param compute Pure computation function whose reactive reads are tracked automatically.
 * @example
 * ```ts
 * const doubled = derived(() => count() * 2);
 * ```
 */
export function derived<T>(compute: () => T): ReadonlyRef<T> {
  let cachedValue: T;
  let hasValue = false;
  let dirty = true;
  const subscribers = new Set<Subscriber>();

  const onDependencyChange: Subscriber = () => {
    if (dirty) return;
    dirty = true;
    if (subscribers.size === 0) {
      cleanupSubscriber(onDependencyChange);
      return;
    }
    const prev = cachedValue;
    const hadPrev = hasValue;
    cleanupSubscriber(onDependencyChange);
    cachedValue = reactiveContext.runWith(onDependencyChange, compute);
    hasValue = true;
    dirty = false;
    if (!hadPrev || !Object.is(prev, cachedValue)) {
      notifySubscribers(subscribers);
    }
  };
  onDependencyChange.deps = new Set();
  onDependencyChange.isDerived = true;

  setSubscribersEmptyHook(subscribers, () => {
    cleanupSubscriber(onDependencyChange);
    dirty = true;
  });

  const read = (() => {
    trackSubscriber(subscribers);
    if (dirty) {
      cleanupSubscriber(onDependencyChange);
      cachedValue = reactiveContext.runWith(onDependencyChange, compute);
      hasValue = true;
      dirty = false;
    }
    return cachedValue;
  }) as ReadonlyRef<T>;

  Object.defineProperty(read, 'value', {
    get: () => read(),
    enumerable: true
  });

  return read;
}
