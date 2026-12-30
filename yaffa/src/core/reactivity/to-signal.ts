import { ref } from './ref';
import type { ReadonlyRef } from './types';

export type SubscribableLike<T> =
  | { subscribe(next: (value: T) => void): { unsubscribe(): void } | (() => void) }
  | ((next: (value: T) => void) => (() => void) | { unsubscribe(): void });

export interface ToSignalOptions<T, R = T> {
  /** Initial value held by the signal before the first emission. */
  initialValue: R;
  /**
   * Optional reducer/accumulator to combine each new emission with the previous signal value
   * (e.g. `(all, msg) => [...all, msg]` for chat messages).
   */
  accumulate?: (prev: R, next: T) => R;
}

/**
 * Bridges any push-based stream (WebSocket listener, Store selector, RxJS Observable, or
 * subscribe function) into a read-only reactive Yaffa `ReadonlyRef<R>` signal.
 *
 * Automatically unsubscribes when `component` unmounts (`__registerCleanup`).
 */
export function toSignal<T, R = T>(
  component: object | null | undefined,
  source: SubscribableLike<T>,
  options: ToSignalOptions<T, R>
): ReadonlyRef<R> & { dispose: () => void } {
  const signal = ref<R>(options.initialValue);

  const onNext = (value: T) => {
    if (options.accumulate) {
      signal.update(prev => options.accumulate!(prev, value));
    } else {
      signal.set(value as unknown as R);
    }
  };

  const sub = typeof source === 'function' ? source(onNext) : source.subscribe(onNext);
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (typeof sub === 'function') sub();
    else sub?.unsubscribe?.();
  };

  const target = component as { __registerCleanup?: (fn: () => void) => void } | null | undefined;
  target?.__registerCleanup?.(cleanup);

  const read = (() => signal()) as ReadonlyRef<R> & { dispose: () => void };
  Object.defineProperty(read, 'value', {
    get: () => signal(),
    enumerable: true,
  });
  read.peek = () => signal.peek();
  read.dispose = cleanup;
  return read;
}
