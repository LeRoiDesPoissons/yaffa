import { cleanupSubscriber, reactiveContext, Subscriber } from "./reactive-context";

/**
 * Runs a reactive side effect immediately and re-runs it whenever any tracked dependency changes.
 * Stale dependencies are automatically cleaned up before each re-run and on disposal.
 *
 * @param fn Effect callback; may return a cleanup function invoked before the next run or on disposal.
 * @returns A `stop()` function that disposes the effect and unsubscribes from all dependencies.
 * @example
 * ```ts
 * const stop = effect(() => console.log('count:', count()));
 * stop();
 * ```
 */
export function effect(fn: () => void | (() => void)): () => void {
  let disposed = false;
  let running = false;
  let rerunPending = false;
  let cleanup: (() => void) | void;

  const runCleanup = () => {
    const prev = cleanup;
    cleanup = undefined;
    if (typeof prev === 'function') {
      reactiveContext.runUntracked(() => prev());
    }
  };

  const runner: Subscriber = () => {
    if (disposed) return;
    if (running) {
      rerunPending = true;
      return;
    }
    running = true;
    try {
      let guard = 0;
      do {
        rerunPending = false;
        runCleanup();
        cleanupSubscriber(runner);
        if (disposed) break;
        cleanup = reactiveContext.runWith(runner, fn);
        guard++;
      } while (rerunPending && !disposed && guard < 100);
      if (rerunPending && !disposed) {
        console.error('[yaffa/reactivity] Infinite reactive loop detected in effect().');
      }
    } finally {
      running = false;
    }
  };
  runner.deps = new Set();

  runner();

  return () => {
    if (disposed) return;
    disposed = true;
    cleanupSubscriber(runner);
    runCleanup();
  };
}
