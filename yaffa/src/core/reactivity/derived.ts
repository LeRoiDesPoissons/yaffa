import {
  cleanupSubscriber,
  notifySubscribers,
  reactiveContext,
  scheduleDerivedCheck,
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
  let lastNotifiedValue: T;
  let hasValue = false;
  let dirty = true;
  const subscribers = new Set<Subscriber>();

  const evaluate = (): T => {
    if (dirty) {
      cleanupSubscriber(onDependencyChange);
      cachedValue = reactiveContext.runWith(onDependencyChange, compute);
      if (!hasValue) {
        hasValue = true;
        lastNotifiedValue = cachedValue;
      }
      dirty = false;
    }
    return cachedValue;
  };

  const checkAndPropagate = () => {
    if (subscribers.size === 0) return;
    const next = evaluate();
    if (!Object.is(lastNotifiedValue, next)) {
      lastNotifiedValue = next;
      notifySubscribers(subscribers);
    }
  };

  const onDependencyChange: Subscriber = () => {
    if (dirty) return;
    dirty = true;
    cleanupSubscriber(onDependencyChange);
    if (subscribers.size === 0) return;
    if (hasValue) {
      // Defer equality verification until the current batch settles (prevents diamond glitches
      // and avoids redundant downstream effect/component re-runs when the value is unchanged).
      scheduleDerivedCheck(checkAndPropagate);
    } else {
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
    return evaluate();
  }) as ReadonlyRef<T>;

  Object.defineProperty(read, 'value', {
    get: () => read(),
    enumerable: true
  });

  read.peek = () => evaluate();

  return read;
}
