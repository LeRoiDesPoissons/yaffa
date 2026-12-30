import { Action, ConnectableComponent, Dispatch, Listener, Reducer, Middleware, EffectAction, NextDispatch } from "./types";
import { isProductionEnvironment, recordDevToolsEvent } from "../core/devtools/history";
import { notifySubscribers, reactiveContext, setSubscribersEmptyHook, trackSubscriber, type Subscriber } from "../core/reactivity/reactive-context";
import type { ReadonlyRef } from "../core/reactivity";
import { attachStoreLocalSync, type LocalSyncHandle, type LocalSyncOptions } from "./helpers/local-sync";

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== 'object' || value === null) return value;
  // TypedArrays cannot be frozen in JS (throws TypeError on non-empty views); skip special built-ins
  if (
    ArrayBuffer.isView(value) ||
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Map ||
    value instanceof Set
  ) {
    return value;
  }
  const obj = value as unknown as object;
  if (seen.has(obj) || Object.isFrozen(obj)) return value;
  seen.add(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze((obj as Record<string, unknown>)[key], seen);
  }
  return Object.freeze(value);
}

const elementCleanups = new WeakMap<object, Set<() => void>>();

export interface SelectOptions<T> {
  /**
   * Custom equality comparator used to determine whether a selected slice actually changed
   * (defaults to `Object.is`). Pass `shallowEqual` when returning a new object/array slice
   * picked from multiple store fields.
   */
  equal?: (a: T, b: T) => boolean;
}

/**
 * Shallow-equality comparator for plain objects and arrays.
 * Use with `store.select(s => ({ a: s.a, b: s.b }), { equal: shallowEqual })` so derived
 * object slices only emit updates when one of their top-level fields actually changes.
 */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

export type AutoTaskTrigger<S> =
  | 'firstMountOnly'
  | 'always'
  | { afterMs: number; when?: (state: S) => boolean }
  | { when: (state: S) => boolean; afterMs?: number };

export interface AutoTaskOptions<S> {
  /**
   * Controls when the auto-task dispatches on `store.connect()` (defaults to `'firstMountOnly'`).
   * - `'firstMountOnly'`: dispatches once on the first component mount.
   * - `'always'`: dispatches every time a component connects.
   * - `{ afterMs }`: dispatches on first connect and again only after `afterMs` has elapsed.
   * - `{ when }`: dispatches only when `when(store.getState())` returns `true` (combinable with `afterMs`).
   */
  trigger?: AutoTaskTrigger<S>;
}

interface RegisteredAutoTask<S, A extends Action> {
  actionOrFactory: A | EffectAction<unknown, S, A> | (() => A | EffectAction<unknown, S, A>);
  trigger: AutoTaskTrigger<S>;
  hasRun: boolean;
  lastRunAt: number;
}

/**
 * Redux-style predictable state container with middleware support and automatic component updates.
 */
export class Store<S, A extends Action = Action> {
  private state: S;
  private readonly initialState: S;
  private listeners = new Set<Listener<S>>();
  private isDispatching = false;
  private isNotifying = false;
  private notifyPending = false;
  private hasRecordedInit = false;
  private connectedComponents = new WeakMap<object, () => void>();
  private connectedCount = 0;
  private disconnectListeners = new Set<(remainingCount: number) => void>();
  private autoTasks: RegisteredAutoTask<S, A>[] = [];
  private dispatchFn: NextDispatch = () => {
    throw new Error('[yaffa/store] Dispatching while constructing middleware is not allowed.');
  };

  constructor(
    private reducer: Reducer<S, A>,
    initialState: S,
    middlewares: Middleware<S, A>[] = []
  ) {
    this.initialState = isProductionEnvironment() ? initialState : deepFreeze(initialState);
    this.state = this.initialState;

    const baseDispatch: NextDispatch = (action: unknown) => {
      if (typeof action === 'function') {
        throw new Error('[yaffa/store] Function action dispatched without effectActionMiddleware.');
      }
      if (this.isDispatching) {
        throw new Error('[yaffa/store] Reducers may not dispatch actions.');
      }

      const prevState = this.state;
      let nextState: S;
      this.isDispatching = true;
      try {
        nextState = this.reducer(prevState, action as A);
      } finally {
        this.isDispatching = false;
      }

      if (!Object.is(nextState, prevState)) {
        if (!isProductionEnvironment()) {
          nextState = deepFreeze(nextState);
        }
        if (!this.hasRecordedInit) {
          this.hasRecordedInit = true;
          recordDevToolsEvent({
            type: 'state',
            label: '@@INIT',
            detail: { state: prevState },
            restore: () => this.replaceState(prevState),
          });
        }
        this.state = nextState;
        recordDevToolsEvent({
          type: 'state',
          label: (action as Action)?.type ?? 'dispatch',
          detail: { action, prevState, nextState },
          restore: () => this.replaceState(nextState),
        });
        this.notifySubscribers(prevState);
      }
    };

    const api = {
      getState: () => this.state,
      dispatch: (<R = void>(action: A | EffectAction<R, S, A>) =>
        this.dispatch(action)) as Dispatch<S, A>
    };

    const chain = middlewares.map(mw => mw(api));
    this.dispatchFn = chain.reduceRight<NextDispatch>(
      (next, mw) => mw(next),
      baseDispatch
    );
  }

  /** Returns the current state snapshot. */
  public getState(): S {
    return this.state;
  }

  /**
   * Resets the store back to its `initialState`, records a `@@RESET` DevTools entry,
   * and notifies all connected components and subscribers.
   */
  public reset(): void {
    const prevState = this.state;
    if (Object.is(this.initialState, prevState)) return;
    this.state = this.initialState;
    recordDevToolsEvent({
      type: 'state',
      label: '@@RESET',
      detail: { prevState, nextState: this.initialState },
      restore: () => this.replaceState(this.initialState),
    });
    this.notifySubscribers(prevState);
  }

  /**
   * Replaces the store state directly (used by DevTools time-travel).
   * Notifies all subscribers without re-running reducers or recording a new history entry.
   */
  public replaceState(nextState: S): void {
    const prevState = this.state;
    if (Object.is(nextState, prevState)) return;
    this.state = isProductionEnvironment() ? nextState : deepFreeze(nextState);
    this.notifySubscribers(prevState);
  }

  private notifySubscribers(prevState: S): void {
    if (this.isNotifying) {
      this.notifyPending = true;
      return;
    }
    this.isNotifying = true;
    try {
      let notifyPrev = prevState;
      let guard = 0;
      do {
        this.notifyPending = false;
        const current = this.state;
        const snapshot = Array.from(this.listeners);
        for (const listener of snapshot) {
          if (!this.listeners.has(listener)) continue;
          try {
            listener(current, notifyPrev);
          } catch (err) {
            console.error('[yaffa/store] Subscriber error:', err);
          }
        }
        notifyPrev = current;
        guard++;
      } while (this.notifyPending && guard < 100);
    } finally {
      this.isNotifying = false;
    }
  }

  /** Dispatches a plain action or an {@link EffectAction} through the middleware chain. */
  public dispatch<R = void>(action: A | EffectAction<R, S, A>): R {
    return this.dispatchFn(action) as R;
  }

  /**
   * Selects a top-level state property as a reactive read-only signal (`items = this.store.select('items')`).
   */
  public select<K extends keyof S>(key: K, options?: SelectOptions<S[K]>): ReadonlyRef<S[K]>;
  /**
   * Selects a derived state slice as a reactive read-only signal (`user = this.store.select(s => ({ name: s.user.name }), { equal: shallowEqual })`).
   */
  public select<T>(selector: (state: S) => T, options?: SelectOptions<T>): ReadonlyRef<T>;
  /**
   * Subscribes to a derived state slice and invokes `callback` whenever the selected reference changes.
   */
  public select<T>(selector: (state: S) => T, callback: (slice: T) => void): () => void;
  public select<T>(
    keyOrSelector: keyof S | ((state: S) => T),
    callbackOrOptions?: ((slice: T) => void) | SelectOptions<T>
  ): ReadonlyRef<T> | (() => void) {
    const selector: (state: S) => T =
      typeof keyOrSelector === 'function'
        ? keyOrSelector
        : (state: S) => state[keyOrSelector] as unknown as T;

    if (typeof callbackOrOptions === 'function') {
      let currentSlice = selector(this.state);
      callbackOrOptions(currentSlice);

      return this.subscribe(nextState => {
        const nextSlice = selector(nextState);
        if (!Object.is(nextSlice, currentSlice)) {
          currentSlice = nextSlice;
          callbackOrOptions(nextSlice);
        }
      });
    }

    const equal = callbackOrOptions?.equal ?? Object.is;
    const subscribers = new Set<Subscriber>();
    let current = selector(this.state);
    let storeUnsub: (() => void) | null = null;

    const detach = () => {
      if (storeUnsub) {
        storeUnsub();
        storeUnsub = null;
      }
    };

    const ensureSubscribed = () => {
      if (storeUnsub) return;
      current = selector(this.state);
      storeUnsub = this.subscribe(nextState => {
        const nextSlice = selector(nextState);
        if (!equal(nextSlice, current)) {
          current = nextSlice;
          notifySubscribers(subscribers);
        }
      });
    };

    setSubscribersEmptyHook(subscribers, detach);

    const read = (() => {
      if (reactiveContext.current) {
        trackSubscriber(subscribers);
        ensureSubscribed();
        return current;
      }
      if (!storeUnsub) {
        const nextSlice = selector(this.state);
        if (!equal(nextSlice, current)) current = nextSlice;
      }
      return current;
    }) as ReadonlyRef<T> & { dispose: () => void };

    Object.defineProperty(read, 'value', {
      get: () => read(),
      enumerable: true
    });

    read.peek = () => {
      if (!storeUnsub) {
        const nextSlice = selector(this.state);
        if (!equal(nextSlice, current)) current = nextSlice;
      }
      return current;
    };

    read.dispose = detach;
    return read;
  }

  /**
   * Watches a property key or derived selector on another `Store` and invokes `callback(next, prev)`
   * whenever the selected value changes (skips the initial value unless `{ immediate: true }`).
   * Returns an unsubscribe function.
   */
  public watchStore<OS, K extends keyof OS>(
    otherStore: Store<OS, any>,
    key: K,
    callback: (next: OS[K], prev: OS[K] | undefined) => void,
    options?: { immediate?: boolean }
  ): () => void;
  public watchStore<OS, T>(
    otherStore: Store<OS, any>,
    selector: (state: OS) => T,
    callback: (next: T, prev: T | undefined) => void,
    options?: { immediate?: boolean }
  ): () => void;
  public watchStore<OS, T>(
    otherStore: Store<OS, any>,
    keyOrSelector: keyof OS | ((state: OS) => T),
    callback: (next: T, prev: T | undefined) => void,
    options: { immediate?: boolean } = {}
  ): () => void {
    const selector: (state: OS) => T =
      typeof keyOrSelector === 'function'
        ? keyOrSelector
        : (state: OS) => state[keyOrSelector] as unknown as T;

    let prev = selector(otherStore.getState());
    if (options.immediate) {
      callback(prev, undefined);
    }

    return otherStore.subscribe(nextState => {
      const next = selector(nextState);
      if (!Object.is(next, prev)) {
        const old = prev;
        prev = next;
        callback(next, old);
      }
    });
  }

  /** Subscribes a listener invoked on every state transition; returns an unsubscribe function. */
  public subscribe(listener: Listener<S>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Registers an action or `EffectAction` factory to be dispatched automatically whenever
   * a component connects to this store (including via automatic mount-time connection).
   * Returns an unregister function.
   */
  public registerAutoTask(
    actionOrFactory: A | EffectAction<unknown, S, A> | (() => A | EffectAction<unknown, S, A>),
    options: AutoTaskOptions<S> = {}
  ): () => void {
    const task: RegisteredAutoTask<S, A> = {
      actionOrFactory,
      trigger: options.trigger ?? 'firstMountOnly',
      hasRun: false,
      lastRunAt: 0,
    };
    this.autoTasks.push(task);
    return () => {
      const idx = this.autoTasks.indexOf(task);
      if (idx !== -1) this.autoTasks.splice(idx, 1);
    };
  }

  private runAutoTasks(): void {
    const now = Date.now();
    for (const task of Array.from(this.autoTasks)) {
      let shouldRun = false;
      const t = task.trigger;
      if (t === 'always') {
        shouldRun = true;
      } else if (t === 'firstMountOnly') {
        shouldRun = !task.hasRun;
      } else {
        const timeOk = t.afterMs === undefined || !task.hasRun || now - task.lastRunAt >= t.afterMs;
        const condOk = t.when === undefined || t.when(this.state);
        shouldRun = timeOk && condOk;
      }

      if (shouldRun) {
        task.hasRun = true;
        task.lastRunAt = now;
        const fn = task.actionOrFactory as unknown as { __yaffaEffectAction?: true };
        const action =
          typeof task.actionOrFactory === 'function' && !fn.__yaffaEffectAction && task.actionOrFactory.length === 0
            ? (task.actionOrFactory as () => A | EffectAction<unknown, S, A>)()
            : (task.actionOrFactory as A | EffectAction<unknown, S, A>);
        const result = this.dispatch(action);
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch(err => {
            console.error('[yaffa/store] AutoTask error:', err);
          });
        }
      }
    }
  }

  /**
   * Registers a callback invoked whenever a connected component unmounts/disconnects,
   * receiving the number of still-connected components.
   */
  public onComponentDisconnect(listener: (remainingCount: number) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  /**
   * Connects this store to `localStorage`, `sessionStorage`, JSON serialization,
   * or a custom {@link StoreStorageAdapter} with conditional restore, sync triggers, and wipe policies.
   */
  public enableLocalSync(options: LocalSyncOptions<S>): LocalSyncHandle {
    return attachStoreLocalSync(this, options);
  }

  /**
   * Connects a component so store state changes schedule batched DOM updates and clean up on unmount.
   * Idempotent per mounted component; also triggers any registered auto-tasks.
   */
  public connect(component: object): () => void {
    const existing = this.connectedComponents.get(component);
    if (existing) return existing;

    const target = component as ConnectableComponent;
    const rawUnsub = this.subscribe(() => {
      target.__triggerUpdate?.();
    });

    this.connectedCount++;
    let disconnected = false;
    const unsubscribe = () => {
      if (disconnected) return;
      disconnected = true;
      this.connectedComponents.delete(component);
      rawUnsub();
      this.connectedCount = Math.max(0, this.connectedCount - 1);
      for (const fn of Array.from(this.disconnectListeners)) {
        fn(this.connectedCount);
      }
    };
    this.connectedComponents.set(component, unsubscribe);

    if (typeof target.__registerCleanup === 'function') {
      target.__registerCleanup(unsubscribe);
      this.runAutoTasks();
      return unsubscribe;
    }

    let set = elementCleanups.get(target);
    if (!set) {
      set = new Set();
      elementCleanups.set(target, set);
      const origDisconnected =
        typeof target.disconnectedCallback === 'function'
          ? target.disconnectedCallback.bind(target)
          : undefined;
      target.disconnectedCallback = () => {
        const cleanups = Array.from(set!);
        set!.clear();
        cleanups.forEach(fn => fn());
        origDisconnected?.();
      };
    }
    set.add(unsubscribe);

    this.runAutoTasks();

    return () => {
      set?.delete(unsubscribe);
      unsubscribe();
    };
  }
}
