# Yaffa Framework — Agent & Developer Reference

Yaffa (`@leroidespoissons/yaffa`) is a compiled TypeScript frontend framework using Angular-style decorators, Proxy + fine-grained signal reactivity, and zero-VDOM surgical DOM updates compiled to native Web Components with Shadow DOM.

> **Read this before writing Yaffa code.** LLMs have no pretraining data on Yaffa, and its template syntax intentionally diverges from Angular/Vue in several places.

---

## Mandatory Setup & Workflow

1. **`tsconfig.json` requirements** (mandatory for decorators & `@Prop()`/`@Emit()`):
   - `"experimentalDecorators": true`
   - `"useDefineForClassFields": false`
2. **`vite.config.ts`**: include `YaffaPlugin()` from `@leroidespoissons/yaffa/vite` and `optimizeDeps: { exclude: ['@leroidespoissons/yaffa'] }`.
3. **Standard agent loop** after every change:
   - Scaffold & auto-register: `npx yaffa g component <path/name>` (also `service`, `module`, `store`, `pipe`, `guard`, `resolver`, `interceptor`, `token`)
   - Validate templates & types: `npx yaffa check`
   - Run tests: `npx yaffa test` (or `yarn test`)
   - Check config/environment: `npx yaffa doctor`
   - Inspect routes / sync OpenAPI types: `npx yaffa routes`, `npx yaffa api:sync <file-or-url>`

---

## Angular / Vue → Yaffa False Friends

| Do NOT write (Angular / Vue) | Write in Yaffa |
|---|---|
| `(click)="save()"` / `v-on:click="save"` | `@click="save()"` or `@click="save"` |
| `*ngIf="ok"` / `v-if="ok"` / `@if (ok)` | `*if="ok"` (with adjacent `*else-if` / `*else`) |
| `*ngFor="let x of xs"` / `v-for="x in xs"` | `*for="x of xs; index as i; trackBy: x.id"` (with optional `*empty`) |
| `*ngSwitch` / `*ngSwitchCase` / `*ngSwitchDefault` | `*switch="expr"` / `*case="'a'"` / `*default` |
| `[(ngModel)]="val"` / `v-model="val"` | `[(value)]="val"` (or `[formControl]="form.controls.name"`) |
| `@Input()` / `@Output()` | `@Prop()` / `@Emit()` / `@Model()` |
| `ngOnInit()` / `ngOnChanges()` / `ngOnDestroy()` | `onMount()` / `onChanges(changes)` / `onUnmount()` |
| `signal()` / `computed()` | `ref()` / `derived()` / `effect()` / `resource()` |
| `document.querySelector(...)` in tests | `fixture.shadowRoot.querySelector(...)` (Shadow DOM default) |
| Manual `this.store.connect(this)` in `onMount()` | **Automatic** — injected `Store` fields auto-connect on mount & disconnect on unmount |

---

## Package Subpath Exports

| Subpath | Contents |
|---|---|
| `@leroidespoissons/yaffa/core` | `@Component`, `@Module`, `@Injectable`, `@Pipe`, `@Directive`, `@Prop`, `@Emit`, `@Model`, `@ViewChild`, `@Observe`, `@Reflect`, `@On`, `@ErrorBoundary`, `Emitter`, `bootstrapModule`, `createFeatureModule`, `InjectionToken`, `DIContainer`, `ref`, `derived`, `effect`, `batch`, `untracked`, `resource`, `toSignal`, `t`, `setLocale`, `registerTranslations`, `configureDevTools` |
| `@leroidespoissons/yaffa/router` | `Router`, `RouterModule`, `CurrentNavigation`, `<router-outlet>`, `<router-link>` |
| `@leroidespoissons/yaffa/store` | `Store`, `createStore`, `createAction`, `createReducer`, `combineReducers`, `createSelector`, `createEntityAdapter`, `createEffectAction`, `effectActionMiddleware`, `shallowEqual` |
| `@leroidespoissons/yaffa/http` | `HttpClient`, `HttpModule`, `ScopedHttpClient`, `pipeMiddlewares`, `bearerAuth`, `jwtAuth`, `oauth2Auth`, `basicAuth`, `apiKeyAuth`, `cookieSessionAuth`, `xsrfMiddleware`, `refreshAuthInterceptor`, `decodeJwtPayload`, `isJwtExpired` |
| `@leroidespoissons/yaffa/ws` | `WebSocketClient`, `WebSocketModule`, `ScopedWebSocketClient`, `pipeWsMiddlewares`, `wsBearerAuth`, `wsApiKeyAuth`, `wsQueryTokenAuth`, `handshakeAuth` |
| `@leroidespoissons/yaffa/forms` | `Form`, `FormField`, `FormArray`, `Validators` |
| `@leroidespoissons/yaffa/testing` | `TestHarness`, `ComponentFixture`, `HttpTestingController`, `WsTestingController` |
| `@leroidespoissons/yaffa/vite` | `YaffaPlugin`, `yaffaTestConfig` |

---

## Templates & Built-Ins

### Template DSL
- **Interpolation & Pipes**: `{{ title }}`, `{{ price | currency:'EUR' }}`, `{{ createdAt | date:'medium' }}`
  - Built-in pipes: `uppercase`, `lowercase`, `json`, `currency`, `date`
- **Bindings**: `[prop]="expr"`, `[attr.aria-label]="expr"`, `[class.active]="cond"`, `[style.background-color]="bg"`, `[(value)]="text"`, `[formControl]="form.controls.email"`
- **Events**: `@click="handler"` (passes `$event`), `@click="count++"`, `@click="save($event)"`, `@click="a(); b()"`
- **Control Flow** (all branches are lazily mounted and cleaned up when hidden):
  - `*if="cond"` / `*else-if="other"` / `*else`
  - `*for="item of items; index as i; trackBy: item.id"` + optional sibling `*empty`
  - `*switch="status"` on parent with `*case="'loading'"` and `*default` children
  - `*defer="viewport"` / `*defer="idle"` / `*defer="interaction"` / `*defer="cond"`
- **Template Refs**: `<input #searchInput />` accessed via `@ViewChild('searchInput') inputEl!: HTMLInputElement;`
- **Slots**: `<slot></slot>` and `<slot name="header"></slot>`
- **Directives**: `use:directiveName="expr"`
  - Built-in directives: `use:clickOutside`, `use:autofocus`, `use:trapFocus`, `use:tooltip`, `use:intersectionObserver`
- **Built-in Custom Elements**:
  - `<router-outlet></router-outlet>`
  - `<router-link to="/tasks" [query]="{ filter: 'open' }" prefetch="hover">Tasks</router-link>`
  - `<error-boundary>` / `@ErrorBoundary()`
  - `<suspense>`
  - `<modal-dialog [open]="isOpen" title="Confirm" @close="isOpen = false">...</modal-dialog>`
  - `<tooltip-overlay text="Help"><button>?</button></tooltip-overlay>`
  - `<devtools-overlay>` (mounted via `configureDevTools()`, never shown in production)

### Component Rules
- `selector` **must** contain a hyphen (Web Component spec, e.g. `user-card`).
- Every component must be listed in a `@Module({ declarations: [...] })`.
- Styles are Shadow DOM scoped via `styleUrl: './my.component.scss'`.

---

## Reactivity & Lifecycle

```ts
import { Component, Prop, Emit, Model, Observe, Reflect, On, ref, derived, effect, resource, toSignal } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'counter-card',
  templateUrl: './counter-card.component.html',
  styleUrl: './counter-card.component.scss',
  providers: [] // optional component-scoped DI providers
})
export class CounterCardComponent {
  @Prop() label = 'Count';
  @Model() value = 0; // two-way bindable via [(value)]="parentVal"
  @Emit() saved = new Emitter<number>();

  count = ref(0);
  doubled = derived(() => this.count() * 2);

  @Reflect('class.positive') get isPositive() { return this.count() > 0; }
  @On('keydown') onKey(e: KeyboardEvent) { if (e.key === '+') this.count.update(n => n + 1); }
  @Observe('label') onLabelChange(next: string, prev: string) {}

  onMount() {}
  onChanges(changes: Record<string, { previousValue: unknown; currentValue: unknown }>) {}
  onUnmount() {}
}
```

- Plain component fields are deeply Proxy-reactive; `ref()` / `derived()` / `effect()` / `resource()` provide fine-grained signals.
- Use `toSignal(this, source, { initialValue, accumulate })` to bridge WebSocket streams or subscribables into a read-only signal with automatic unmount cleanup.

---

## Store (State Management)

Injected `Store` fields **auto-connect on component mount** and auto-disconnect on unmount.

```ts
import { Injectable } from '@leroidespoissons/yaffa/core';
import {
  Store, createAction, createReducer, combineReducers,
  createEntityAdapter, createSelector, effectActionMiddleware, shallowEqual
} from '@leroidespoissons/yaffa/store';

export const setFilter = createAction<'SET_FILTER', string>('SET_FILTER');
export const addTask = createAction<'ADD_TASK', Task>('ADD_TASK');

const tasksAdapter = createEntityAdapter<Task>();
const tasksReducer = createReducer(tasksAdapter.getInitialState(), on => {
  on(addTask, (state, action) => tasksAdapter.addOne(state, action.payload));
});

@Injectable()
export class AppStore extends Store<AppState, AppAction> {
  constructor() {
    super(combineReducers({ tasks: tasksReducer, filter: filterReducer }), initialState, [effectActionMiddleware]);
    // Optional: automatic effect on mount
    this.registerAutoTask(loadTasksEffect, { run: 'firstMountOnly' });
    // Optional: localStorage / sessionStorage / custom StoreStorageAdapter sync
    this.enableLocalSync({ key: 'app-state', storage: 'localStorage', pick: ['filter'], syncOn: 'change' });
  }
}
```

In a component:
```ts
export class TaskListComponent {
  constructor(private store: AppStore) {}
  filter = this.store.select('filter'); // ReadonlyRef<string>, read as filter() in template
  summary = this.store.select(s => ({ total: s.tasks.ids.length, filter: s.filter }), { equal: shallowEqual });
  setAll() { this.store.dispatch(setFilter('all')); }
}
```

- Cross-store reactions: `chatStore.watchStore(authStore, s => s.user, (user) => { if (!user) chatStore.reset(); })`.
- Store state is deep-frozen in dev mode to catch accidental mutation.

---

## HTTP Client & OpenAPI

Configure once in `AppModule` with `HttpModule.forRoot()` (use either `schema` or `schemaUrl`, never both):

```ts
@Module({
  imports: [
    HttpModule.forRoot({
      baseUrl: '/api',
      schemaUrl: 'https://api.example.com/openapi.json',
      schemaMode: 'strict', // 'strict' | 'warn' | 'off'
      middlewares: [jwtAuth({ storageKey: 'access_token' })]
    })
  ]
})
export class AppModule {}
```

- Feature-level config: `HttpModule.forFeature({ path: '/users', middlewares: [...] })`.
- Service-level path scoping: `private api = this.http.scope('/users').use(bearerAuth(() => token));`.
- Streaming SSE/NDJSON: `for await (const chunk of this.http.stream('/events')) { ... }`.
- Type generation: run `npx yaffa api:sync <file-or-url>` to generate `src/yaffa-api.d.ts` (or auto-sync via `YaffaPlugin({ validateApiSchema: true })`).

---

## WebSockets

```ts
@Module({
  imports: [
    WebSocketModule.forRoot({
      url: 'wss://api.example.com/ws',
      autoConnect: true,
      middlewares: [wsBearerAuth(() => token)]
    })
  ]
})
export class AppModule {}
```

- Channel scoping: `const chat = this.ws.scope('chat:');`
- Direct Store binding with batching:
  `const stop = chat.bindStore(this.chatStore, { message: msgs => addMessages(msgs) }, { batchMs: 100, batchMode: 'array', maxBatchSize: 50 });`
- Signal bridge: `messages = chat.toSignal(this, 'message', { initialValue: [], accumulate: (all, m) => [...all, m] });`
- RPC: `const res = await this.ws.request('ping', { ts: Date.now() }, { timeoutMs: 5000 });`
- Rooms: `this.ws.join('lobby')` / `this.ws.leave('lobby')` (auto-rejoined on reconnect).

---

## Forms

```ts
import { Form, FormField, FormArray, Validators } from '@leroidespoissons/yaffa/forms';

form = new Form({
  title: new FormField('', [Validators.required, Validators.minLength(3)]),
  age: new FormField(18, [Validators.min(18), Validators.max(120)]),
  accepted: new FormField(false, [Validators.requiredTrue]),
  tags: new FormArray([new FormField('yaffa')])
});
```

- Bind inputs with `[formControl]="form.controls.title"`.
- Submit flow: `this.form.markAsSubmitted(); if (await this.form.validateAsync() && this.form.valid) { ... }`.
- Partial updates: `this.form.patchValue({ title: 'Updated', tags: ['v3'] })`.

---

## Router

- Define routes in `@Module({ routes: [...] })` (or `RouterModule.forChild('/prefix', routes)`).
- Programmatic: `Router.navigate('/tasks', { query: { page: 2 }, mergeQuery: true })`.
- Reactive params/query/data: inject `CurrentNavigation` (`nav.getParam('id')`, `nav.getQuery('filter')`, `nav.data`).
- Guards & resolvers: `canActivate`, `canDeactivate`, `resolve`, `loadingComponent`, `errorComponent`, `loadComponent`, `loadModule`.

---

## Testing

```ts
import { TestHarness, HttpTestingController, WsTestingController } from '@leroidespoissons/yaffa/testing';

beforeEach(() => {
  TestHarness.configureTestingModule({
    declarations: [MyComponent],
    providers: [{ provide: ApiService, useValue: mockApi }]
  });
});

it('renders in Shadow DOM', async () => {
  const fixture = TestHarness.createComponent(MyComponent);
  fixture.componentInstance.title = 'Hello';
  await fixture.whenStable();
  expect(fixture.shadowRoot.textContent).toContain('Hello');
});
```
