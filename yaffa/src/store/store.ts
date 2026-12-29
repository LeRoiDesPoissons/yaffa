import { Action, ConnectableComponent, Dispatch, Listener, Reducer, Middleware, EffectAction, NextDispatch } from "./types";
import { recordDevToolsEvent } from "../core/devtools/history";

const elementCleanups = new WeakMap<object, Set<() => void>>();

/**
 * Redux-style predictable state container with middleware support and automatic component updates.
 */
export class Store<S, A extends Action = Action> {
  private state: S;
  private listeners = new Set<Listener<S>>();
  private isDispatching = false;
  private isNotifying = false;
  private notifyPending = false;
  private hasRecordedInit = false;
  private dispatchFn: NextDispatch = () => {
    throw new Error('[yaffa/store] Dispatching while constructing middleware is not allowed.');
  };

  constructor(
    private reducer: Reducer<S, A>,
    initialState: S,
    middlewares: Middleware<S, A>[] = []
  ) {
    this.state = initialState;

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
   * Replaces the store state directly (used by DevTools time-travel).
   * Notifies all subscribers without re-running reducers or recording a new history entry.
   */
  public replaceState(nextState: S): void {
    const prevState = this.state;
    if (Object.is(nextState, prevState)) return;
    this.state = nextState;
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

  /** Subscribes to a derived state slice and invokes `callback` whenever the selected reference changes. */
  public select<T>(selector: (state: S) => T, callback: (slice: T) => void): () => void {
    let currentSlice = selector(this.state);
    callback(currentSlice);

    return this.subscribe(nextState => {
      const nextSlice = selector(nextState);
      if (!Object.is(nextSlice, currentSlice)) {
        currentSlice = nextSlice;
        callback(nextSlice);
      }
    });
  }

  /** Subscribes a listener invoked on every state transition; returns an unsubscribe function. */
  public subscribe(listener: Listener<S>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Connects a component so store state changes schedule batched DOM updates and clean up on unmount. */
  public connect(component: object): () => void {
    const target = component as ConnectableComponent;
    const unsubscribe = this.subscribe(() => {
      target.__triggerUpdate?.();
    });

    if (typeof target.__registerCleanup === 'function') {
      target.__registerCleanup(unsubscribe);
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

    return () => {
      set?.delete(unsubscribe);
      unsubscribe();
    };
  }
}
