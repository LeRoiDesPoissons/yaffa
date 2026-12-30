### Yaffa — Yet Another Frontend Framework Again

Yaffa is a lightweight, compiled TypeScript frontend framework that combines class-and-decorator ergonomics with **Proxy-based microtask reactivity and zero-VDOM surgical DOM updates**, compiled directly into native Web Components with Shadow DOM encapsulation.

It is HEAVILY inspired by Angular because I do like it the most of all the FE frameworks I've used so far.

**DISCLAIMER: THIS IS NOT MEANT AS A SERIOUS FRAMEWORK TO BE USED, THIS IS AN EXPERIMENT FOR MYSELF TO LEARN HOW THESE THINGS WORK. IT WILL NOT BE GOOD, PERFORMANCE WILL SUCK, BUGS WILL BE PLENTYFULL AND STUFF MIGHT JUST NOT WORK, _DO_ _NOT_ _USE_ _IN_ _PRODUCTION_**

_another disclaimer, although I started implementation fully myself I did need to use AI to help me with some parts (especially the compiler part) because I just couldn't figure it out_

## Core Architecture

- Compile-Time DOM Generation (@leroidespoissons/yaffa/vite): A Vite plugin parses @Component decorators, external .html templates, and .scss stylesheets into direct DOM creation and update instructions.
- Proxy Reactivity & Batching (@leroidespoissons/yaffa/core): Deep Proxy wrappers intercept property and array mutations, batching DOM updates via queueMicrotask.
- Modular Entry Points: Cleanly separated sub-packages (@leroidespoissons/yaffa/core, @leroidespoissons/yaffa/router, @leroidespoissons/yaffa/store, @leroidespoissons/yaffa/http, @leroidespoissons/yaffa/ws, @leroidespoissons/yaffa/forms, @leroidespoissons/yaffa/testing, @leroidespoissons/yaffa/vite) plus an integrated CLI (`yaffa`).


## Installation & Setup

### 0. Configure GitHub Packages Registry (`.npmrc`)

`@leroidespoissons/yaffa` is published to GitHub Packages. Add a `.npmrc` file in your project root (`yaffa new` creates this automatically):
```ini
@leroidespoissons:registry=https://npm.pkg.github.com
```

### 1. Configure tsconfig.json

Enable experimental decorators and disable useDefineForClassFields so class properties work cleanly with `@Prop()` and `@Emit()` accessors:
Include libs to support features.
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "experimentalDecorators": true,
    "useDefineForClassFields": false
  },
  "include": ["src"]
}
```

### 2. Configure vite.config.ts

Add `YaffaPlugin()` and `yaffaTestConfig()` to your Vite configuration (install `sass` if using `.scss` stylesheets):
```typescript
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [YaffaPlugin()],
  optimizeDeps: {
    exclude: ['@leroidespoissons/yaffa']
  },
  test: yaffaTestConfig()
});
```

## Package Overview

Sub-package	Purpose
#### @leroidespoissons/yaffa/core
  - `@Component`, `@Module`, `@Injectable`, `@Pipe`, `@Directive`
  - `@Prop`, `@Emit`, `@Model`, `@ViewChild`, `@Observe`, `@Reflect`, `@On`
  - `Emitter`, `bootstrapModule`, `createFeatureModule`
  - `InjectionToken`, `DIContainer`, and `useValue` / `useClass` / `useFactory` providers
  - Fine-grained reactivity: `ref()`, `derived()`, `effect()`, `resource()`
  - Built-in pipes: `uppercase`, `lowercase`, `json`, `currency`, `date`, `number`, `translate`
  - Lifecycle interfaces (`OnMount`, `OnChanges`, `OnUnmount`)
  - Native `<slot>` content projection
#### @leroidespoissons/yaffa/router
  - `Router`, `CurrentNavigation`, `<router-outlet>`, `<router-link>`
  - **Typesafe routing**: Auto-generated `src/yaffa-routes.d.ts` checks `Router.navigate()` and `<router-link to / [to]>` at compile time
  - Query parameters on `Router.navigate()` & `<router-link [query]>` with `mergeQuery` support
  - Nested child routes, dynamic `:params`, `redirectTo`, `title`, scroll restoration
  - `canActivate` & `canDeactivate` route guards, `resolve` data resolvers
  - Reactive `CurrentNavigation` (`nav.query`, `nav.params`, `nav.data`) & `Router.subscribe()`
  - Lazy loading (`loadModule`, `loadComponent`)
#### @leroidespoissons/yaffa/store
  - Redux-style `Store`, `createStore`, `createAction`, `createReducer`, `combineReducers`, `createEntityAdapter`, `createSelector`, `effectActionMiddleware`, `createEffectAction`, `shallowEqual`
  - **Autoconnect on mount**: injected `Store` fields automatically connect on mount and disconnect on unmount
  - Reactive `store.select('key')` / `store.select(fn, { equal })`, cross-store `watchStore()`, `registerAutoTask()`, and `enableLocalSync()` (`localStorage`, `sessionStorage`, or custom `StoreStorageAdapter`)
#### @leroidespoissons/yaffa/http
  - Injectable `HttpClient`, `HttpModule.forRoot()`, `HttpModule.forFeature()`, and path-scoped `http.scope('/users')` clients
  - Typed middleware pipelines (`pipeMiddlewares`), auth strategies (`bearerAuth`, `jwtAuth`, `oauth2Auth`, `basicAuth`, `apiKeyAuth`, `cookieSessionAuth`), `xsrfMiddleware`, `refreshAuthInterceptor`, and upload/download progress callbacks
  - OpenAPI 3.x runtime schema validation (`schema` or `schemaUrl`, `'strict' | 'warn' | 'off'`) and `yaffa api:sync <file-or-url>` type codegen
  - Request/response interceptors, `Blob`/`URLSearchParams`/`FormData` body support, and `+json` / empty-body handling
  - Exponential-backoff retries and bounded hierarchical `CacheKey` caching with race-safe invalidation
#### @leroidespoissons/yaffa/ws
  - `WebSocketClient`, `WebSocketModule.forRoot()`, `WebSocketModule.forFeature()`, and channel-scoped `ws.scope('chat:')` clients
  - Typed middleware pipelines (`pipeWsMiddlewares`), auth helpers (`wsBearerAuth`, `wsApiKeyAuth`, `wsQueryTokenAuth`), `handshakeAuth` config option, RPC `ws.request()`, room `join()`/`leave()` auto-resubscribe, reactive `status`/`lastError` signals, exponential-backoff reconnect, heartbeats, outbound queue, and OpenAPI `x-yaffa-ws` schema validation
#### @leroidespoissons/yaffa/forms
  - Strongly typed `Form`, `FormField`, `FormArray`, `[formControl]` binding, `patchValue()`, `markAsSubmitted()`
  - Built-in `Validators` (`required`, `requiredTrue`, `min`, `max`, `minLength`, `maxLength`, `pattern`, `email`), async validators, and `zodValidator` / `valibotValidator` adapters
#### @leroidespoissons/yaffa/vite
  - Build-time AST transformer & smart expression compiler
  - Deterministic client bundle splitting (`yaffa-runtime`, `vendor`, route chunks) & SHA-256 `yaffa-manifest.json` emission
  - `ts-morph` control-flow template type-checker (toggleable via `YaffaPlugin({ typecheck: false })`)
  - Custom element tag validator with `line:column` diagnostics, and state-preserving HMR.
#### In-Page DevTools (`@leroidespoissons/yaffa/core`)
  - Configurable `<devtools-overlay>` via `configureDevTools({ enabled, modules, maxHistory })` — strictly disabled in production
  - Selective modules (`components`, `state`, `requests`, `routes`, `di`, `profiler`) and backward/forward time-travel history

#### @leroidespoissons/yaffa/testing
  - `TestHarness` and `ComponentFixture` for mounting components, mocking providers, flushing microtasks (`whenStable()`), and querying Shadow DOM in Vitest
  - `HttpTestingController` (`expectOne().flush()` / `.error()` / `verify()`) and `WsTestingController` (`open()`, `emitServer()`, `expectSent()`)
#### Yaffa CLI & IDE Support
  - `yaffa new`, `yaffa dev`, `yaffa build`, `yaffa test`, `yaffa check [--watch]`, `yaffa doctor`, `yaffa routes`, `yaffa api:sync`, `yaffa docs [topic|list]`, `yaffa llms`, `yaffa setup-ide`
  - `yaffa g` schematics: `component`, `service`, `module`, `store`, `pipe`, `guard`, `resolver`, `interceptor`, `token` (with `--dry-run`, `--skip-tests`, `--flat`)
  - Bundled `AGENTS.md` / `llms.txt` inside the npm package for AI coding agents
  - Universal `yaffa-lsp --stdio` language server (Neovim, Zed, Helix, Sublime, Emacs, JetBrains) + bundled VS Code extension (`vscode-yaffa.vsix`) auto-installed on `postinstall`



## Feature Guide


### 1. Components, Templates & Content Projection (@leroidespoissons/yaffa/core)

Components pair a TypeScript class with external .html and .scss files scoped automatically via Shadow DOM. Native <slot> and named <slot name="..."> elements project light-DOM children cleanly:
```html
<!-- ui-card.component.html -->
<div class="card">
  <header><slot name="header"></slot></header>
  <div class="body"><slot></slot></div>
</div>
```

#### Template Syntax

- Text Interpolation: `{{ username }}`, multiline expressions, or comparisons like `{{ items.length > 0 ? items.length : 'None' }}` (with HTML entity decoding)
- Pipes: `{{ title | uppercase }}`, `{{ price | currency:'EUR' }}`, or custom `@Pipe({ name: 'myPipe' })`
- Event Binding: `@click="notifyParent"`, `@click="count++"`, `@click="() => save()"`, or `@selectUser="onSelect($event)"`
- Property & Attribute Binding: `[username]="currentUser.name"` and `[attr.aria-label]="label"`
- Two-Way Binding: `[(value)]="draftText"` or `[(checked)]="isDone"`
- Reactive Form Binding: `[formControl]="form.controls.title"` (syncs both DOM events and programmatic `setValue()`/`reset()`/`markAllAsTouched()`)
- Class & Style Bindings: `[class.active]="isSelected"`, `[style.color]="statusColor"`, and kebab-case `[style.background-color]="bg"`
- Inline SVG: `<svg>` and child SVG elements are created with the SVG namespace automatically
- Host Bindings & Listeners: `@Reflect('class.active')`, `@Reflect('attr.disabled')`, `@On('click')`
- Conditionals & Switch: `*if="!isLoading && user"`, `*else-if`, `*else`, and `*switch` / `*case` / `*default` (lazily mounted with automatic cleanup)
- Keyed & Nested Loops: `*for="item of items; index as i; trackBy: item.id"` with optional `*empty` fallback (per-row isolated pools for nested `*for`)
- Deferred Rendering & Refs: `*defer="viewport|idle|interaction|cond"`, `#ref` template references (`@ViewChild`), and `use:*` directives (`use:clickOutside`, `use:autofocus`, `use:trapFocus`, `use:tooltip`, `use:intersectionObserver`)
- Built-in Elements: `<router-link>`, `<router-outlet>`, `<error-boundary>`, `<suspense-boundary>`, `<modal-dialog>`, `<tooltip-overlay>`, `<devtools-overlay>`

### 2. Reactivity, Lifecycle & Dependency Injection (@leroidespoissons/yaffa/core)

Alongside Proxy reactivity on component properties, you can use fine-grained refs and async resources with automatic dependency cleanup when effects dispose, branches switch, or components unmount:
```typescript
const count = ref(0);
const doubled = derived(() => count() * 2);
const users = resource((signal) => http.get<User[]>('/users', { signal }));
```

Component lifecycle runs `onChanges()` before `onMount()`, cleans up subscriptions on `onUnmount()`, and re-runs `onMount()` if re-attached (for example when toggling `*if`).

Register custom tokens and providers in `@Module({ providers: [...] })` or child injectors, and consume them via `Injector.resolve(API_URL)` or `useFactory` + `deps: [API_URL]`:
```typescript
const API_URL = new InjectionToken<string>('API_URL');

@Module({
  providers: [
    { provide: API_URL, useValue: 'https://api.example.com' }
  ]
})
export class AppModule {}
```

### 3. Routing (@leroidespoissons/yaffa/router)

Supports nested outlets, dynamic `:params`, query parameters (`Router.navigate(to, { query, mergeQuery, replace })` and `<router-link [query]>`), `redirectTo`, `title`, `canActivate`, `canDeactivate`, `resolve`, scroll restoration, `CurrentNavigation`, `Router.subscribe()`, and feature module sub-routes via `forChild('/prefix')`:
```typescript
const routes = [
  { path: '', redirectTo: '/', pathMatch: 'full' },
  {
    path: '/:id',
    title: 'Task Detail',
    component: TaskDetailComponent,
    canActivate: (to) => /^\d+$/.test(to.params.id) || '/',
    resolve: { task: (to) => api.getTask(to.params.id) }
  }
];

// Programmatic navigation with query params
Router.navigate('/tasks', { query: { filter: 'active', page: 2 } });
Router.navigate('/tasks', { query: { page: 3 }, mergeQuery: true });
```

```html
<!-- Declarative navigation with query params -->
<router-link to="/tasks" [query]="{ filter: 'active' }">Active Tasks</router-link>
```

Inject `CurrentNavigation` in any component to read `params`, `query`, and `data` reactively without `@Prop()`:
```typescript
@Component({ selector: 'tasks-page', templateUrl: './tasks.component.html' })
export class TasksComponent {
  constructor(public nav: CurrentNavigation) {}

  get filter() {
    return this.nav.getQuery('filter') ?? 'all';
  }
}
```

### 4. Global Redux Store (@leroidespoissons/yaffa/store)

```typescript
@Injectable()
export class AppStore extends Store<AppState, AppAction> {
  constructor() {
    super(appReducer, initialState, [effectActionMiddleware]);
    this.registerAutoTask(() => loadTasks(), { trigger: 'firstMountOnly' });
    this.enableLocalSync({ key: 'app-state', storage: 'localStorage', syncOn: 'change' });
  }
}
```
Injected `Store` fields **auto-connect on component mount** and auto-disconnect on unmount. Select reactive slices directly as component properties with `items = this.store.select('items')`, compose reducers with `createAction` / `createReducer` / `combineReducers` / `createEntityAdapter` / `createSelector`, and react across stores with `watchStore()`.

### 5. HTTP Client (@leroidespoissons/yaffa/http)

```typescript
const tasks = await this.http.get<Task[]>('/todos', {
  params: { _limit: 6 },
  cacheKey: ['tasks', 'list', filter],
  cacheTtlMs: 30_000,
  retry: { count: 2, delayMs: 250, backoffFactor: 2 }
});

// Invalidate all list query variants while keeping detail caches intact
this.http.invalidateCache(['tasks', 'list']);
```

### 6. Reactive Forms (@leroidespoissons/yaffa/forms)

```typescript
form = new Form({
  title: new FormField('', [Validators.required, Validators.minLength(3)]),
  assigneeEmail: new FormField('', [Validators.email])
});
```

### 7. Component Unit Testing (@leroidespoissons/yaffa/testing)

`TestHarness.configureTestingModule()` supports full `Provider` definitions (`useValue`, `useClass`, `useFactory`, and `InjectionToken`) and automatically resets `Injector`, registered modules, and `Router` state between tests:

```typescript
describe('TaskCardComponent', () => {
  beforeEach(() => {
    TestHarness.configureTestingModule({
      declarations: [TaskCardComponent]
    });
  });

  it('renders task title', async () => {
    const fixture = TestHarness.createComponent(TaskCardComponent);
    fixture.componentInstance.task = { id: 1, title: 'Ship Yaffa v1.0', completed: false };
    await fixture.whenStable();

    expect(fixture.shadowRoot.textContent).toContain('Ship Yaffa v1.0');
  });
});
```

### 8. Devtools & Runtime Diagnostics (@leroidespoissons/yaffa/core)

When an app bootstraps via `bootstrapModule()`, Yaffa attaches `window.__YAFFA__` for inspecting live state in the browser console:
- `window.__YAFFA__.components()` — inspect all mounted component instances and their reactive state
- `window.__YAFFA__.injector` — inspect the root `DIContainer`
- `window.__YAFFA__.pipes` — inspect registered pipes

Runtime guards automatically warn on duplicate `*for` `trackBy` keys and abort infinite update loops.