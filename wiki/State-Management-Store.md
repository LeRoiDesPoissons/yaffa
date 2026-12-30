# State Management (`@leroidespoissons/yaffa/store`)

Yaffa ships a lightweight Redux-style `Store` with middleware, async `createEffectAction()` helpers, and `store.connect(this)` for automatic component updates.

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

Call `this.store.connect(this)` inside `onMount()`. Yaffa automatically schedules batched updates on state changes and unsubscribes when the component unmounts:

```typescript
@Component({
  selector: 'task-list-page',
  templateUrl: './task-list.component.html'
})
export class TaskListComponent implements OnMount {
  constructor(private store: TasksStore) {}

  onMount() {
    this.store.connect(this);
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
