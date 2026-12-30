import { describe, it, expect } from 'vitest';
import { shallowEqual, Store } from './store';
import { createAction } from './helpers/create-action';
import { createEffectAction } from './helpers/create-effect-action';
import { effectActionMiddleware } from './middleware/effect-action-middleware';

describe('Store audit regression tests', () => {
  it('delivers re-entrant dispatch state in order and skips unsubscribed listeners', () => {
    const store = new Store<number, { type: string; payload?: number }>(
      (s, a) => (a.type === 'SET' ? (a.payload ?? s) : s),
      0
    );
    const seen: number[] = [];
    store.subscribe(s => {
      if (s === 1) store.dispatch({ type: 'SET', payload: 2 });
    });
    store.select(s => s, v => seen.push(v));
    store.dispatch({ type: 'SET', payload: 1 });
    expect(seen).toEqual([0, 1, 2]);
  });

  it('throws when dispatching a function action without effectActionMiddleware', () => {
    const store = new Store<number>((s) => s, 0);
    expect(() => store.dispatch((() => {}) as never)).toThrow(/effectActionMiddleware/);
  });

  it('createEffectAction does not dispatch rejected if fulfilled subscriber throws', async () => {
    type Act = { type: string; payload?: unknown };
    const dispatched: string[] = [];
    const store = new Store<{ status: string }, Act>(
      (s, a) => {
        dispatched.push(a.type);
        return { status: a.type };
      },
      { status: 'idle' },
      [effectActionMiddleware]
    );

    const errSpy = () => {
      if (store.getState().status === 'items/fulfilled') {
        throw new Error('render bug');
      }
    };
    store.subscribe(errSpy);

    const load = createEffectAction<void, string>('items', async () => 'ok');
    const result = await store.dispatch(load(undefined));
    expect(result).toBe('ok');
    expect(dispatched).toEqual(['items/pending', 'items/fulfilled']);
  });

  it('auto-connects injected stores on component mount, disconnects on unmount, and runs autoTasks', async () => {
    const { BaseComponent } = await import('../core/component/base.component');

    type S = { count: number; items: string[] };
    type A = { type: 'INC' } | { type: 'SET_ITEMS'; payload: string[] };
    const store = new Store<S, A>(
      (s, a) => {
        if (a.type === 'INC') return { ...s, count: s.count + 1 };
        if (a.type === 'SET_ITEMS') return { ...s, items: a.payload };
        return s;
      },
      { count: 0, items: [] },
      [effectActionMiddleware]
    );

    let firstMountCalls = 0;
    let alwaysCalls = 0;
    let conditionalCalls = 0;
    let timedCalls = 0;

    store.registerAutoTask(
      () => {
        firstMountCalls++;
        return { type: 'INC' as const };
      },
      { trigger: 'firstMountOnly' }
    );
    store.registerAutoTask(
      () => {
        alwaysCalls++;
        return { type: 'INC' as const };
      },
      { trigger: 'always' }
    );
    store.registerAutoTask(
      () => {
        conditionalCalls++;
        return { type: 'SET_ITEMS' as const, payload: ['loaded'] };
      },
      { trigger: { when: state => state.items.length === 0 } }
    );
    store.registerAutoTask(
      () => {
        timedCalls++;
        return { type: 'INC' as const };
      },
      { trigger: { afterMs: 25 } }
    );

    let updates = 0;
    class AutoConnEl extends BaseComponent {
      public myStore = store;
      public __mount() {}
      public __update() {
        updates++;
      }
    }
    const tag = 'yaffa-autoconn-el';
    if (!customElements.get(tag)) customElements.define(tag, AutoConnEl);

    const el1 = document.createElement(tag) as AutoConnEl;
    document.body.appendChild(el1);

    expect(firstMountCalls).toBe(1);
    expect(alwaysCalls).toBe(1);
    expect(conditionalCalls).toBe(1);
    expect(timedCalls).toBe(1);

    // Store updates trigger component re-render automatically
    const beforeUpdates = updates;
    store.dispatch({ type: 'INC' });
    await Promise.resolve();
    expect(updates).toBeGreaterThan(beforeUpdates);

    // Unmount el1 -> disconnects
    el1.remove();
    const afterRemove = updates;
    store.dispatch({ type: 'INC' });
    await Promise.resolve();
    expect(updates).toBe(afterRemove);

    // Mount el2 immediately -> only 'always' runs (firstMountOnly already ran, items not empty, afterMs not elapsed)
    const el2 = document.createElement(tag) as AutoConnEl;
    document.body.appendChild(el2);
    expect(firstMountCalls).toBe(1);
    expect(alwaysCalls).toBe(2);
    expect(conditionalCalls).toBe(1);
    expect(timedCalls).toBe(1);
    el2.remove();

    // Wait > 25ms and mount el3 -> 'always' and 'afterMs' both run
    await new Promise(r => setTimeout(r, 35));
    const el3 = document.createElement(tag) as AutoConnEl;
    document.body.appendChild(el3);
    expect(alwaysCalls).toBe(3);
    expect(timedCalls).toBe(2);
    el3.remove();
  });

  it('supports store.select(key) reactive signals and typed createAction() creators', () => {
    const SetFilterAction = createAction<'all' | 'done'>('tasks/setFilter');
    const ResetAction = createAction('tasks/reset');

    type S = { filter: 'all' | 'done'; items: string[] };
    type A = ReturnType<typeof SetFilterAction> | ReturnType<typeof ResetAction>;

    const store = new Store<S, A>(
      (state, action) => {
        if (SetFilterAction.match(action)) return { ...state, filter: action.payload };
        if (ResetAction.match(action)) return { filter: 'all', items: [] };
        return state;
      },
      { filter: 'all', items: ['a', 'b'] }
    );

    const filter = store.select('filter');
    const count = store.select(s => s.items.length);

    expect(filter()).toBe('all');
    expect(count()).toBe(2);

    store.dispatch(SetFilterAction('done'));
    expect(filter()).toBe('done');

    store.dispatch(ResetAction());
    expect(filter()).toBe('all');
    expect(count()).toBe(0);
  });

  it('watches another store property via watchStore() and fires only on changes', () => {
    const LogoutAction = createAction('auth/logout');
    const ResetChatAction = createAction('chat/reset');

    const authStore = new Store<{ isAuthenticated: boolean }, ReturnType<typeof LogoutAction>>(
      (state, action) => (LogoutAction.match(action) ? { isAuthenticated: false } : state),
      { isAuthenticated: true }
    );

    const chatStore = new Store<{ messages: string[] }, ReturnType<typeof ResetChatAction>>(
      (state, action) => (ResetChatAction.match(action) ? { messages: [] } : state),
      { messages: ['hello', 'world'] }
    );

    const transitions: Array<[boolean, boolean | undefined]> = [];
    const unwatch = chatStore.watchStore(authStore, 'isAuthenticated', (next, prev) => {
      transitions.push([next, prev]);
      if (!next) chatStore.dispatch(ResetChatAction());
    });

    // Does not fire immediately by default
    expect(transitions).toEqual([]);
    expect(chatStore.getState().messages).toEqual(['hello', 'world']);

    authStore.dispatch(LogoutAction());
    expect(transitions).toEqual([[false, true]]);
    expect(chatStore.getState().messages).toEqual([]);

    unwatch();
  });

  it('prevents redundant signal updates on multi-property slices when using shallowEqual', async () => {
    const { effect } = await import('../core/reactivity');
    const SetTheme = createAction<string, 'ui/theme'>('ui/theme');
    const SetName = createAction<string, 'user/name'>('user/name');

    type S = { user: { name: string; role: string }; theme: string };
    type A = ReturnType<typeof SetTheme> | ReturnType<typeof SetName>;

    const store = new Store<S, A>(
      (state, action) => {
        if (SetTheme.match(action)) return { ...state, theme: action.payload };
        if (SetName.match(action)) return { ...state, user: { ...state.user, name: action.payload } };
        return state;
      },
      { user: { name: 'Ada', role: 'admin' }, theme: 'dark' }
    );

    const userSlice = store.select(
      s => ({ name: s.user.name, role: s.user.role }),
      { equal: shallowEqual }
    );

    let runs = 0;
    const stop = effect(() => {
      userSlice();
      runs++;
    });
    expect(runs).toBe(1);

    // Unrelated state change -> shallowEqual sees same { name, role } -> no re-run!
    store.dispatch(SetTheme('light'));
    expect(runs).toBe(1);

    // Selected field changes -> triggers update!
    store.dispatch(SetName('Grace'));
    expect(runs).toBe(2);
    expect(userSlice()).toEqual({ name: 'Grace', role: 'admin' });

    stop();
  });

  it('deep-freezes store state in development to prevent accidental mutations', () => {
    const store = new Store<{ user: { name: string }; items: string[] }, { type: 'NOOP' }>(
      s => s,
      { user: { name: 'Ada' }, items: ['a'] }
    );

    expect(() => {
      (store.getState().user as { name: string }).name = 'Mutated';
    }).toThrow(TypeError);

    expect(() => {
      store.getState().items.push('b');
    }).toThrow(TypeError);
  });
});
