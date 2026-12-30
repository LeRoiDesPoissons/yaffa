# State Management (`@leroidespoissons/yaffa/store`)

Yaffa ships a lightweight Redux-style `Store` with middleware, async `createEffectAction()` helpers, fine-grained `store.select()` signals, and automatic component connect/disconnect on mount.

## Defining a Store

```typescript
import { Injectable } from '@leroidespoissons/yaffa/core';
import { Store, Action, effectActionMiddleware, createEffectAction } from '@leroidespoissons/yaffa/store';
import { TaskApiService, Task } from '../core/api.service';

export interface TasksState {
  items: Task[];
  loading: boolean;
  error: string | null;
}

const initialState: TasksState = {
  items: [],
  loading: false,
  error: null
};

function tasksReducer(state: TasksState, action: Action): TasksState {
  switch (action.type) {
    case 'tasks/load/pending':
      return { ...state, loading: true, error: null };
    case 'tasks/load/fulfilled':
      return { ...state, loading: false, items: action.payload as Task[] };
    case 'tasks/load/rejected':
      return { ...state, loading: false, error: action.payload as string };
    default:
      return state;
  }
}

@Injectable()
export class TasksStore extends Store<TasksState, Action> {
  public loadTasks;

  constructor(private api: TaskApiService) {
    super(tasksReducer, initialState, [effectActionMiddleware]);

    this.loadTasks = createEffectAction<'all' | 'active', Task[]>(
      'tasks/load',
      async (filter) => await this.api.getTasks(filter)
    );
  }
}
```

## Connecting a Component

Any `Store` injected as a component field **automatically connects on mount** and disconnects on unmount — you do not need to call `this.store.connect(this)` manually (calling it manually is still safe and idempotent):

```typescript
@Component({
  selector: 'task-list-page',
  templateUrl: './task-list.component.html'
})
export class TaskListComponent implements OnMount {
  items = this.store.select('items');

  constructor(private store: TasksStore) {}

  onMount() {
    this.store.dispatch(this.store.loadTasks('all'));
  }

  get state() {
    return this.store.getState();
  }
}
```

## Slice Subscriptions (`select`)

```typescript
const unsubscribe = store.select(
  state => state.items.length,
  count => console.log('Task count:', count)
);
```

## Standalone Store Factory

```typescript
import { createStore, effectActionMiddleware } from '@leroidespoissons/yaffa/store';

const counterStore = createStore(counterReducer, { count: 0 }, [effectActionMiddleware]);
```


## Autoconnect on Mount & Auto-Tasks (`registerAutoTask`)

### Automatic Connect & Disconnect
Any `Store` instance injected onto a Yaffa component (e.g. `constructor(private store: TasksStore)`) is **automatically connected on mount** and **disconnected on unmount** — no need to call `this.store.connect(this)` manually (calling it manually is still safe and idempotent).

### Auto-Tasks (`registerAutoTask`)
Register actions or `EffectAction` factories in your store constructor so they dispatch automatically whenever a component connects:

```ts
@Injectable()
export class TasksStore extends Store<TasksState, TasksAction> {
  loadTasks = createEffectAction('tasks/load', async (filter: string) => {
    return await this.api.getTasks(filter);
  });

  constructor(private api: TaskApiService) {
    super(tasksReducer, initialState, [effectActionMiddleware]);

    this.registerAutoTask(() => this.loadTasks('all'), {
      // 'firstMountOnly' | 'always' | { afterMs: 30_000 } | { when: state => state.items.length === 0 }
      trigger: { when: state => state.items.length === 0 },
    });
  }
}
```


## Direct Signal Selectors (`store.select('key')`) & Typed Actions (`createAction`)

Bind component properties directly to store slices as reactive signals and dispatch predefined typed action creators:

```ts
import { createAction } from '@leroidespoissons/yaffa/store';

export const SetFilterAction = createAction<'all' | 'done'>('tasks/setFilter');
export const ResetTasksAction = createAction('tasks/reset');

// In your component:
@Component({ selector: 'task-list', templateUrl: './task-list.component.html' })
export class TaskListComponent {
  items = this.store.select('items');
  filter = this.store.select('filter');
  doneCount = this.store.select(s => s.items.filter(t => t.done).length);

  constructor(private store: TasksStore) {}

  setFilter(f: 'all' | 'done') {
    this.store.dispatch(SetFilterAction(f));
  }
}
```


## Watching Other Stores (`watchStore`)

React to state changes in another store (for example, disconnecting WebSockets and clearing chat state when `AuthStore.isAuthenticated` turns `false`):

```ts
@Injectable()
export class ChatStore extends Store<ChatState, ChatAction> {
  constructor(authStore: AuthStore, ws: WebSocketClient) {
    super(chatReducer, initialState, [effectActionMiddleware]);

    this.watchStore(authStore, 'isAuthenticated', (isAuth, wasAuth) => {
      if (wasAuth && !isAuth) {
        ws.disconnect();
        this.dispatch(ResetChatAction());
      }
    });
  }
}
```


## Selecting Multi-Property Slices (`shallowEqual` & `{ equal }`)

When a store holds large nested objects and a component only needs a few fields, you can pick them into a slice and pass `{ equal: shallowEqual }`:

```ts
import { Component } from '@leroidespoissons/yaffa/core';
import { shallowEqual } from '@leroidespoissons/yaffa/store';

@Component({ selector: 'user-badge', templateUrl: './user-badge.component.html' })
export class UserBadgeComponent {
  // Only updates when `user.name` or `user.role` actually changes —
  // unrelated store updates (like `theme` or `notifications`) are ignored.
  userSummary = this.store.select(
    s => ({ name: s.user.name, role: s.user.role }),
    { equal: shallowEqual }
  );

  constructor(private store: AppStore) {}
}
```

### Best Practices (Avoid Abusing `shallowEqual`)
- **Prefer direct key or single-field selectors first**: `this.store.select('items')` or `this.store.select(s => s.user.name)` uses `Object.is()` directly with zero allocation overhead — you do **not** need `shallowEqual` for primitives or single object references.
- **Keep slices flat and small**: `shallowEqual` compares only top-level keys (`Object.is(a[k], b[k])`). Do **not** return freshly constructed nested objects or `.map()`/`.filter()` arrays inside a `shallowEqual` slice (a new inner array reference will always fail shallow equality and defeat the optimization).
- **Avoid heavy computation inside selectors**: Selectors run on every store dispatch to check for changes. For expensive derived values, select the raw inputs and compute with `derived(() => ...)`.
- **Don't select the entire store state**: Selecting `s => ({ ...s })` with `shallowEqual` defeats fine-grained updates and re-renders the component on any unrelated top-level change.


## Dev-Mode Immutability (`deepFreeze`)

In development builds, `Store` automatically deep-freezes its initial state and every new state returned by your reducer. Attempting to mutate a store object or array directly in a component (e.g. `this.items().push(...)` or `this.store.getState().user.name = '...'`) immediately throws a `TypeError`. In production builds (`NODE_ENV === 'production'` / `import.meta.env.PROD`), freezing is skipped for zero runtime overhead.


## Local Sync (`enableLocalSync` & `StoreStorageAdapter`)

Persist any `Store` to `localStorage`, `sessionStorage`, JSON (`sync.toJson()`), or a custom backend implementing `StoreStorageAdapter`:

```ts
import type { StoreStorageAdapter } from '@leroidespoissons/yaffa/store';

// Any custom backend (IndexedDB, Electron FS, encrypted storage, etc.) implements:
export interface StoreStorageAdapter {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}
```

```ts
@Injectable()
export class AuthStore extends Store<AuthState, AuthAction> {
  constructor() {
    super(authReducer, initialState);

    this.enableLocalSync({
      key: 'yaffa_auth',
      storage: 'localStorage', // 'localStorage' | 'sessionStorage' | custom StoreStorageAdapter
      pick: ['token', 'user'],
      restore: persisted => Boolean(persisted.token), // optional conditional restore
      syncOn: 'change',                               // 'change' | 'unmount' | (next, prev) => boolean
      debounceMs: 100,                                // optional debounce
      wipeWhen: state => !state.isAuthenticated,      // wipe on condition
      wipeOnUnmount: false,                           // or wipe when last component unmounts
      ttlMs: 24 * 60 * 60 * 1000,                     // wipe/ignore after 24h since last usage
    });
  }
}
```


## `createReducer`, `combineReducers`, `createEntityAdapter`, `createSelector` & `store.reset()`

```ts
import {
  Store,
  createAction,
  createReducer,
  combineReducers,
  createEntityAdapter,
  createSelector,
} from '@leroidespoissons/yaffa/store';

const tasksAdapter = createEntityAdapter<Task>({
  sortComparer: (a, b) => a.title.localeCompare(b.title),
});

const AddTask = createAction<Task, 'tasks/add'>('tasks/add');
const SetQuery = createAction<string, 'ui/query'>('ui/query');

const tasksReducer = createReducer(tasksAdapter.getInitialState(), on => {
  on(AddTask, (state, action) => tasksAdapter.addOne(state, action.payload));
});

const uiReducer = createReducer({ query: '' }, on => {
  on(SetQuery, (state, action) => ({ ...state, query: action.payload }));
});

const rootReducer = combineReducers({ tasks: tasksReducer, ui: uiReducer });

// Memoized derived selector (only recomputes when inputs change)
const taskSelectors = tasksAdapter.getSelectors((s: RootState) => s.tasks);
const selectFiltered = createSelector(
  taskSelectors.selectAll,
  (s: RootState) => s.ui.query,
  (all, query) => all.filter(t => t.title.includes(query))
);

// Restore initialState cleanly (e.g. on logout)
store.reset();
```
