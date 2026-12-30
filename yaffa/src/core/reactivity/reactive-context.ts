export type Subscriber = (() => void) & {
  deps?: Set<Set<Subscriber>>;
  isDerived?: boolean;
};

const subscriberStack: Array<Subscriber | undefined> = [];
const emptyHooks = new WeakMap<Set<Subscriber>, () => void>();

let batchDepth = 0;
const pendingDerivedChecks = new Set<() => void>();
const pendingEffects = new Set<Subscriber>();

export function scheduleDerivedCheck(check: () => void): void {
  batch(() => {
    pendingDerivedChecks.add(check);
  });
}

export function setSubscribersEmptyHook(subscribers: Set<Subscriber>, onEmpty: () => void): void {
  emptyHooks.set(subscribers, onEmpty);
}

export function trackSubscriber(subscribers: Set<Subscriber>): void {
  const active = subscriberStack[subscriberStack.length - 1];
  if (!active) return;
  subscribers.add(active);
  if (active.deps) {
    active.deps.add(subscribers);
  }
}

export function cleanupSubscriber(subscriber: Subscriber): void {
  if (!subscriber.deps) return;
  for (const depSet of subscriber.deps) {
    depSet.delete(subscriber);
    if (depSet.size === 0) {
      emptyHooks.get(depSet)?.();
    }
  }
  subscriber.deps.clear();
}

export function notifySubscribers(subscribers: Set<Subscriber>): void {
  batch(() => {
    for (const sub of Array.from(subscribers)) {
      if (sub.isDerived) {
        sub();
      } else {
        pendingEffects.add(sub);
      }
    }
  });
}

/**
 * Batches multiple `ref.set()` mutations so downstream `effect()`s run once after all updates settle.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0 && (pendingDerivedChecks.size > 0 || pendingEffects.size > 0)) {
      batchDepth++;
      let guard = 0;
      let firstError: unknown;
      let hasError = false;
      try {
        while ((pendingDerivedChecks.size > 0 || pendingEffects.size > 0) && guard < 100) {
          guard++;
          if (pendingDerivedChecks.size > 0) {
            const checks = Array.from(pendingDerivedChecks);
            pendingDerivedChecks.clear();
            for (const check of checks) {
              try {
                check();
              } catch (err) {
                if (!hasError) {
                  hasError = true;
                  firstError = err;
                }
              }
            }
            if (pendingDerivedChecks.size > 0) continue;
          }
          if (pendingEffects.size > 0) {
            const toRun = Array.from(pendingEffects);
            pendingEffects.clear();
            for (const sub of toRun) {
              try {
                sub();
              } catch (err) {
                if (!hasError) {
                  hasError = true;
                  firstError = err;
                }
              }
            }
          }
        }
        if (pendingDerivedChecks.size > 0 || pendingEffects.size > 0) {
          console.error('[yaffa/reactivity] Infinite reactive loop detected in batch(); discarding pending effects.');
          pendingDerivedChecks.clear();
          pendingEffects.clear();
        }
      } finally {
        batchDepth--;
      }
      if (hasError) throw firstError;
    }
  }
}

/**
 * Runs `fn` without tracking any reactive signal reads inside `fn`.
 */
export function untracked<T>(fn: () => T): T {
  return reactiveContext.runUntracked(fn);
}

export const reactiveContext = {
  get current(): Subscriber | undefined {
    return subscriberStack[subscriberStack.length - 1];
  },
  runWith<T>(subscriber: Subscriber, fn: () => T): T {
    subscriberStack.push(subscriber);
    try {
      return fn();
    } finally {
      subscriberStack.pop();
    }
  },
  runUntracked<T>(fn: () => T): T {
    subscriberStack.push(undefined);
    try {
      return fn();
    } finally {
      subscriberStack.pop();
    }
  }
};
