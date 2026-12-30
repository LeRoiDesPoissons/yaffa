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
    cleanupSubscriber(onDependencyChange);
    if (subscribers.size === 0) return;
    // Mark all downstream derived nodes dirty first, and queue effects to pull fresh values
    // after the entire batch/graph has been invalidated (prevents diamond glitches).
    notifySubscribers(subscribers);
  };
  onDependencyChange.deps = new Set();
  onDependencyChange.isDerived = true;

  setSubscribersEmptyHook(subscribers, () => {
    cleanupSubscriber(onDependencyChange);
    dirty = true;
  });

  const evaluate = (): T => {
    if (dirty) {
      cleanupSubscriber(onDependencyChange);
      cachedValue = reactiveContext.runWith(onDependencyChange, compute);
      hasValue = true;
      dirty = false;
    }
    return cachedValue;
  };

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
