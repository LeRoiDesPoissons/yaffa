# Testing (`@leroidespoissons/yaffa/testing`)

Yaffa integrates with **Vitest** and **happy-dom** via `yaffaTestConfig()` (from `@leroidespoissons/yaffa/vite`) and `TestHarness` / `ComponentFixture` (from `@leroidespoissons/yaffa/testing`).

## Configuring Vitest

```typescript
// vite.config.ts
import { defineConfig } from 'vitest/config';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [YaffaPlugin()],
  test: yaffaTestConfig()
});
```

## Component Unit Tests

`TestHarness.configureTestingModule()` supports full `Provider` definitions (`useValue`, `useClass`, `useFactory`, `InjectionToken`) and automatically resets `Injector`, registered modules, and `Router` state before each test:

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestHarness } from '@leroidespoissons/yaffa/testing';
import { TaskListComponent } from './task-list.component';
import { TaskApiService } from '../../../core/api.service';
import { TasksStore } from '../../task.store';

describe('TaskListComponent', () => {
  const mockApi = {
    getTasks: vi.fn().mockResolvedValue([{ id: 1, title: 'Ship Yaffa', completed: false }])
  };

  beforeEach(() => {
    TestHarness.configureTestingModule({
      declarations: [TaskListComponent],
      providers: [
        { provide: TaskApiService, useValue: mockApi },
        TasksStore
      ]
    });
  });

  it('loads tasks and validates form input', async () => {
    const fixture = TestHarness.createComponent(TaskListComponent);
    await fixture.whenStable();

    expect(mockApi.getTasks).toHaveBeenCalledWith('all');

    const input = fixture.query<HTMLInputElement>('input')!;
    input.value = 'Write wiki docs';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(fixture.componentInstance.taskForm.valid).toBe(true);
    expect(fixture.shadowRoot.textContent).toContain('Ship Yaffa');
  });
});
```

## `ComponentFixture` API

- `fixture.componentInstance` — Reactive `__proxy` of the mounted component
- `fixture.element` — Host `HTMLElement`
- `fixture.shadowRoot` — Component's open `ShadowRoot`
- `fixture.whenStable()` — Awaits microtask and macrotask update flushes
- `fixture.query(selector)` / `fixture.queryAll(selector)` — Queries inside `shadowRoot`
- `fixture.destroy()` — Removes the element from `document.body`


## Mocking HTTP & WebSockets (`HttpTestingController` & `WsTestingController`)

```ts
import { HttpTestingController, WsTestingController } from '@leroidespoissons/yaffa/testing';
import { HttpClient } from '@leroidespoissons/yaffa/http';
import { WebSocketClient } from '@leroidespoissons/yaffa/ws';

const httpCtrl = new HttpTestingController().install();
const http = new HttpClient();
const promise = http.get('/api/users');
httpCtrl.expectOne('/api/users').flush([{ id: 1 }]);
await promise;
httpCtrl.verify();
httpCtrl.restore();

const wsCtrl = new WsTestingController();
const ws = new WebSocketClient();
ws.connect('wss://test.local/ws', { WebSocketImpl: wsCtrl.WebSocketImpl });
wsCtrl.open();
ws.send('chat:message', { text: 'hi' });
expect(wsCtrl.expectSent('chat:message').payload).toEqual({ text: 'hi' });
wsCtrl.emitServer('chat:message', { text: 'hello back' });
```
