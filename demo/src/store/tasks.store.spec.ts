import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Injector } from '@leroidespoissons/yaffa/core';
import { HttpModule } from '@leroidespoissons/yaffa/http';
import { WebSocketModule } from '@leroidespoissons/yaffa/ws';
import { HttpTestingController, TestHarness, WsTestingController } from '@leroidespoissons/yaffa/testing';
import { AuthStore, logoutUser } from './auth.store';
import { TasksStore, selectAllTasks, setFilter } from './tasks.store';
import { TasksApiService } from '../services/tasks-api.service';
import { LiveUpdatesService } from '../services/live-updates.service';
import type { Task } from '../shared/models';

const SAMPLE_TASK: Task = {
  id: 't-1',
  title: 'Ship TaskFlow',
  description: 'End-to-end demo',
  status: 'todo',
  priority: 'high',
  assignee: 'Ada',
  tags: ['demo'],
  budget: 1200,
  createdAt: '2026-12-30T10:00:00.000Z'
};

describe('TasksStore', () => {
  let httpMock: HttpTestingController;
  let wsMock: WsTestingController;

  beforeEach(() => {
    localStorage.clear();
    httpMock = new HttpTestingController().install();
    wsMock = new WsTestingController();

    TestHarness.configureTestingModule({
      imports: [
        HttpModule.forRoot({ baseUrl: '/api' }),
        WebSocketModule.forRoot({
          url: 'ws://localhost/ws',
          autoConnect: true,
          WebSocketImpl: wsMock.WebSocketImpl
        })
      ],
      providers: [AuthStore, TasksApiService, LiveUpdatesService, TasksStore]
    });
  });

  afterEach(() => {
    httpMock.restore();
    TestHarness.reset();
  });

  it('loads tasks via HTTP, applies WebSocket updates, and resets filter on logout', async () => {
    const store = Injector.resolve(TasksStore);
    const auth = Injector.resolve(AuthStore);

    const loadPromise = store.dispatch(store.loadTasks());
    httpMock.expectOne('/api/tasks').flush([SAMPLE_TASK]);
    await loadPromise;
    httpMock.verify();

    expect(selectAllTasks(store.getState())).toHaveLength(1);

    wsMock.open();
    wsMock.emitServer('tasks:updated', { ...SAMPLE_TASK, status: 'done' });
    await new Promise(r => setTimeout(r, 80));
    expect(selectAllTasks(store.getState())[0].status).toBe('done');

    store.dispatch(setFilter('done'));
    expect(store.getState().filter).toBe('done');
    auth.dispatch(logoutUser());
    expect(store.getState().filter).toBe('all');
  });
});
