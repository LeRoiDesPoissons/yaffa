import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpTestingController, TestHarness, WsTestingController } from '@leroidespoissons/yaffa/testing';
import { AppComponent } from './app.component';
import { UiCardComponent } from './shared/ui-card.component';
import { TaskDetailComponent } from './features/tasks/task-detail.component';
import { TasksApiService } from './services/tasks-api.service';
import { AuthStore } from './store/auth.store';
import { HttpModule } from '@leroidespoissons/yaffa/http';
import { WebSocketModule } from '@leroidespoissons/yaffa/ws';
import { APP_CONFIG } from './shared/tokens';
import './shared/priority-badge.pipe';

describe('App & UiCard integration', () => {
  let httpMock: HttpTestingController;
  let wsMock: WsTestingController;

  beforeEach(() => {
    httpMock = new HttpTestingController().install();
    wsMock = new WsTestingController();
    TestHarness.configureTestingModule({
      declarations: [AppComponent, UiCardComponent, TaskDetailComponent],
      imports: [
        HttpModule.forRoot({ baseUrl: '/api' }),
        WebSocketModule.forRoot({
          url: 'ws://localhost/ws',
          autoConnect: false,
          WebSocketImpl: wsMock.WebSocketImpl
        })
      ],
      providers: [
        { provide: APP_CONFIG, useValue: { appName: 'TaskFlow', version: '3.0.0' } },
        AuthStore,
        TasksApiService
      ]
    });
  });

  afterEach(() => {
    httpMock.restore();
    TestHarness.reset();
  });

  it('renders <ui-card> inside TaskDetailComponent', async () => {
    const fixture = TestHarness.createComponent(TaskDetailComponent, {
      task: {
        id: 't-1',
        title: 'Test Task',
        description: 'Desc',
        status: 'todo',
        priority: 'high',
        assignee: 'Ada',
        tags: [],
        budget: 100,
        createdAt: '2026-12-30T10:00:00.000Z'
      }
    });
    await fixture.whenStable();

    const cards = fixture.queryAll('ui-card');
    expect(cards.length).toBe(2);
    expect(cards[0].shadowRoot).toBeTruthy();
    expect(cards[0].textContent).toContain('Test Task');
  });
});
