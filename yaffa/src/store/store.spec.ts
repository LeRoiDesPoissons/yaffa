import { describe, it, expect } from 'vitest';
import { shallowEqual, Store } from './store';
import { createAction } from './helpers/create-action';
import { createEffectAction } from './helpers/create-effect-action';
import { createReducer, combineReducers } from './helpers/create-reducer';
import { createEntityAdapter } from './helpers/create-entity-adapter';
import { createSelector } from './helpers/create-selector';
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

  it('persists, conditionally restores, syncs, and wipes store state via enableLocalSync() and custom StoreStorageAdapter', async () => {
    const backing = new Map<string, string>();
    const customAdapter = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };

    const SetToken = createAction<string | null, 'auth/token'>('auth/token');
    type S = { token: string | null; count: number };
    type A = ReturnType<typeof SetToken>;

    // Pre-populate storage to verify conditional restore
    backing.set(
      'auth_state',
      JSON.stringify({ updatedAt: Date.now(), state: { token: 'saved-jwt' } })
    );

    const store = new Store<S, A>(
      (state, action) => (SetToken.match(action) ? { ...state, token: action.payload } : state),
      { token: null, count: 0 }
    );

    const sync = store.enableLocalSync({
      key: 'auth_state',
      storage: customAdapter,
      pick: ['token'],
      restore: persisted => Boolean(persisted.token),
      syncOn: 'change',
      wipeWhen: state => state.token === null,
      ttlMs: 60_000,
    });

    await Promise.resolve();
    expect(store.getState().token).toBe('saved-jwt');
    expect(sync.toJson()).toBe(JSON.stringify({ token: 'saved-jwt' }));

    // Updating token syncs to custom adapter
    store.dispatch(SetToken('new-jwt'));
    await Promise.resolve();
    expect(backing.get('auth_state')).toContain('new-jwt');

    // Setting token to null triggers wipeWhen
    store.dispatch(SetToken(null));
    await Promise.resolve();
    expect(backing.has('auth_state')).toBe(false);

    // Expired TTL entry is wiped and not restored
    backing.set(
      'auth_state',
      JSON.stringify({ updatedAt: Date.now() - 120_000, state: { token: 'expired-jwt' } })
    );
    const restored = await sync.restoreNow();
    expect(restored).toBe(false);
    expect(backing.has('auth_state')).toBe(false);

    sync.stop();
  });

  it('supports createReducer, combineReducers, createEntityAdapter, createSelector, and store.reset()', () => {
    interface Task {
      id: string;
      title: string;
      done: boolean;
    }

    const tasksAdapter = createEntityAdapter<Task>({
      sortComparer: (a, b) => a.title.localeCompare(b.title),
    });

    const AddTask = createAction<Task, 'tasks/add'>('tasks/add');
    const ToggleTask = createAction<string, 'tasks/toggle'>('tasks/toggle');
    const SetQuery = createAction<string, 'ui/query'>('ui/query');

    const initialTasks = tasksAdapter.getInitialState();
    const tasksReducer = createReducer(initialTasks, on => {
      on(AddTask, (s, a) => tasksAdapter.addOne(s, a.payload));
      on(ToggleTask, (s, a) => {
        const cur = s.entities[a.payload];
        return cur ? tasksAdapter.updateOne(s, { id: a.payload, changes: { done: !cur.done } }) : s;
      });
    });

    const uiReducer = createReducer({ query: '' }, on => {
      on(SetQuery, (s, a) => ({ ...s, query: a.payload }));
    });

    const rootReducer = combineReducers({ tasks: tasksReducer, ui: uiReducer });
    const store = new Store(rootReducer, { tasks: initialTasks, ui: { query: '' } });

    const taskSelectors = tasksAdapter.getSelectors((s: ReturnType<typeof store.getState>) => s.tasks);
    let computeRuns = 0;
    const selectFiltered = createSelector(
      taskSelectors.selectAll,
      (s: ReturnType<typeof store.getState>) => s.ui.query,
      (all, query) => {
        computeRuns++;
        return all.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      }
    );

    store.dispatch(AddTask({ id: '2', title: 'Beta', done: false }));
    store.dispatch(AddTask({ id: '1', title: 'Alpha', done: false }));
    expect(taskSelectors.selectAll(store.getState()).map(t => t.title)).toEqual(['Alpha', 'Beta']);

    expect(selectFiltered(store.getState()).length).toBe(2);
    expect(selectFiltered(store.getState()).length).toBe(2);
    expect(computeRuns).toBe(1); // Memoized!

    store.dispatch(SetQuery('alp'));
    expect(selectFiltered(store.getState()).map(t => t.title)).toEqual(['Alpha']);
    expect(computeRuns).toBe(2);

    store.dispatch(ToggleTask('1'));
    expect(taskSelectors.selectById('1')(store.getState())?.done).toBe(true);

    // Reset restores initial state cleanly
    store.reset();
    expect(taskSelectors.selectTotal(store.getState())).toBe(0);
    expect(store.getState().ui.query).toBe('');
  });
});
