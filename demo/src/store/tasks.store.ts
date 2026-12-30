import { Injectable } from '@leroidespoissons/yaffa/core';
import {
  Store,
  combineReducers,
  createAction,
  createEffectAction,
  createEntityAdapter,
  createReducer,
  createSelector,
  effectActionMiddleware
} from '@leroidespoissons/yaffa/store';
import type { EntityState } from '@leroidespoissons/yaffa/store';
import { TasksApiService } from '../services/tasks-api.service';
import { LiveUpdatesService } from '../services/live-updates.service';
import { AuthStore } from './auth.store';
import type { CreateTaskInput, Task, TaskFilter } from '../shared/models';

export interface TasksState {
  entities: EntityState<Task>;
  filter: TaskFilter;
  search: string;
  loading: boolean;
  error: string | null;
}

export const tasksAdapter = createEntityAdapter<Task>({
  sortComparer: (a, b) => b.createdAt.localeCompare(a.createdAt)
});

export const setFilter = createAction<TaskFilter>('tasks/setFilter');
export const setSearch = createAction<string>('tasks/setSearch');
export const wsTaskCreated = createAction<Task>('tasks/wsCreated');
export const wsTaskUpdated = createAction<Task>('tasks/wsUpdated');
export const wsTaskDeleted = createAction<{ id: string }>('tasks/wsDeleted');

const entitySelectors = tasksAdapter.getSelectors((s: TasksState) => s.entities);

export const selectAllTasks = entitySelectors.selectAll;

export const selectFilteredTasks = createSelector(
  selectAllTasks,
  (s: TasksState) => s.filter,
  (s: TasksState) => s.search,
  (tasks, filter, search) => {
    const q = search.trim().toLowerCase();
    return tasks.filter(task => {
      if (filter !== 'all' && task.status !== filter) return false;
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.assignee.toLowerCase().includes(q) ||
        task.tags.some(tag => tag.toLowerCase().includes(q))
      );
    });
  }
);

export const selectCounts = createSelector(selectAllTasks, tasks => ({
  all: tasks.length,
  todo: tasks.filter(t => t.status === 'todo').length,
  inProgress: tasks.filter(t => t.status === 'in-progress').length,
  done: tasks.filter(t => t.status === 'done').length
}));

const initialEntities = tasksAdapter.getInitialState();
const initialState: TasksState = {
  entities: initialEntities,
  filter: 'all',
  search: '',
  loading: false,
  error: null
};

@Injectable()
export class TasksStore extends Store<TasksState> {
  readonly loadTasks = createEffectAction<void, Task[], TasksState>('tasks/load', async () =>
    this.api.list()
  );

  readonly createTask = createEffectAction<CreateTaskInput, Task, TasksState>(
    'tasks/create',
    async input => this.api.create(input)
  );

  readonly updateTask = createEffectAction<{ id: string; patch: Partial<Task> }, Task, TasksState>(
    'tasks/update',
    async ({ id, patch }) => this.api.update(id, patch)
  );

  readonly deleteTask = createEffectAction<string, string, TasksState>(
    'tasks/delete',
    async id => {
      await this.api.remove(id);
      return id;
    }
  );

  constructor(
    private api: TasksApiService,
    private live: LiveUpdatesService,
    authStore: AuthStore
  ) {
    const entitiesReducer = createReducer(initialEntities, on => {
      on('tasks/load/fulfilled', (state, action) =>
        tasksAdapter.setAll(state, (action.payload as Task[]) ?? [])
      );
      on('tasks/create/fulfilled', (state, action) =>
        tasksAdapter.upsertOne(state, action.payload as Task)
      );
      on('tasks/update/fulfilled', (state, action) =>
        tasksAdapter.upsertOne(state, action.payload as Task)
      );
      on('tasks/delete/fulfilled', (state, action) =>
        tasksAdapter.removeOne(state, action.payload as string)
      );
      on(wsTaskCreated, (state, action) => tasksAdapter.upsertOne(state, action.payload));
      on(wsTaskUpdated, (state, action) => tasksAdapter.upsertOne(state, action.payload));
      on(wsTaskDeleted, (state, action) => tasksAdapter.removeOne(state, action.payload.id));
    });

    const filterReducer = createReducer<TaskFilter>('all', on => {
      on(setFilter, (_s, action) => action.payload);
    });

    const searchReducer = createReducer<string>('', on => {
      on(setSearch, (_s, action) => action.payload);
    });

    const loadingReducer = createReducer<boolean>(false, on => {
      on('tasks/load/pending', () => true);
      on('tasks/load/fulfilled', () => false);
      on('tasks/load/rejected', () => false);
    });

    const errorReducer = createReducer<string | null>(null, on => {
      on('tasks/load/pending', () => null);
      on('tasks/load/rejected', (_s, action) => String(action.payload ?? 'Failed to load tasks'));
    });

    super(
      combineReducers<TasksState>({
        entities: entitiesReducer,
        filter: filterReducer,
        search: searchReducer,
        loading: loadingReducer,
        error: errorReducer
      }),
      initialState,
      [effectActionMiddleware]
    );

    // Auto-load tasks on first component mount
    this.registerAutoTask(() => this.loadTasks(), { trigger: 'firstMountOnly' });

    // Persist filter & search preferences to localStorage
    this.enableLocalSync({
      key: 'taskflow-prefs',
      storage: 'localStorage',
      pick: ['filter', 'search'],
      syncOn: 'change'
    });

    // Bridge live WebSocket events directly into the store with batching
    this.live.channel.bindStore(
      this,
      {
        created: task => wsTaskCreated(task),
        updated: task => wsTaskUpdated(task),
        deleted: payload => wsTaskDeleted(payload)
      },
      { batchMs: 50 }
    );

    // Cross-store reaction: reset search/filter when user signs out
    this.watchStore(authStore, 'user', user => {
      if (!user) {
        this.dispatch(setFilter('all'));
        this.dispatch(setSearch(''));
      }
    });
  }
}
