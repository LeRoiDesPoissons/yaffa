# Yaffa — Yet Another Frontend Framework Again Wiki

Welcome to the official documentation wiki for **Yaffa**, a lightweight, compiled TypeScript frontend framework built on native Web Components, Shadow DOM encapsulation, Proxy + fine-grained reactivity, and zero-VDOM surgical DOM updates.

> [!NOTE]
> Yaffa is an experimental framework inspired by Angular's class-and-decorator architecture, designed to be small, readable, and easy to hack on.

## Documentation Map

| Guide | Topics Covered |
| :--- | :--- |
| [[Getting-Started]] | CLI scaffolding, `.npmrc` setup, manual Vite + TypeScript setup, project structure |
| [[Components-and-Templates]] | `@Component`, Shadow DOM, `<slot>`, template syntax, `@Prop`, `@Emit`, `@Model`, `@ViewChild`, `@Reflect`, `@On`, directives, `*defer` |
| [[Reactivity-and-Lifecycle]] | Proxy reactivity, `ref()`, `derived()`, `effect()`, `batch()`, `untracked()`, `resource()`, `toSignal()`, `OnMount`, `OnChanges`, `OnUnmount`, `@Observe` |
| [[Modules-and-Dependency-Injection]] | `@Module`, `bootstrapModule`, `forChild`, `@Injectable`, `InjectionToken`, `DIContainer`, component-scoped DI |
| [[Routing]] | `Router`, `CurrentNavigation`, `<router-outlet>`, `<router-link>`, query params, guards, resolvers, lazy loading, typesafe routes |
| [[State-Management-Store]] | `Store`, autoconnect on mount, `store.select()`, `createAction`, `createReducer`, `createEntityAdapter`, `createSelector`, `registerAutoTask`, `enableLocalSync`, `watchStore` |
| [[HTTP-Client]] | `HttpClient`, `HttpModule.forRoot/forFeature`, `scope()`, auth middlewares, SSE `stream()`, retries, hierarchical `CacheKey` caching, OpenAPI 3.x validation & `yaffa api:sync` |
| [[WebSockets]] | `@leroidespoissons/yaffa/ws` `WebSocketClient`, `WebSocketModule.forRoot/forFeature`, `scope()`, `bindStore()`, `toSignal()`, RPC `request()`, rooms, auto-reconnect, heartbeats |
| [[Reactive-Forms]] | `Form`, `FormField`, `FormArray`, `Validators`, async validators, `zodValidator`, `valibotValidator`, `[formControl]` binding |
| [[Pipes]] | Built-in pipes (`uppercase`, `lowercase`, `json`, `currency`, `date`, `number`, `translate`) and custom `@Pipe()` |
| [[DevTools]] | Configurable `<devtools-overlay>`, production safety, selective modules, request log, time-travel history |
| [[Testing]] | `TestHarness`, `ComponentFixture`, `HttpTestingController`, `WsTestingController`, Shadow DOM queries in Vitest |
| [[CLI-and-Vite-Plugin]] | `yaffa` CLI commands (`docs`, `llms`, `api:sync`, `g`), `YaffaPlugin()`, template typechecking, bundle splitting, HMR |
| [[IDE-Support]] | VS Code extension (`yaffa setup-ide`) and universal `yaffa-lsp` server for Neovim, Zed, Helix, JetBrains |

## Package Entry Points

- `@leroidespoissons/yaffa/core` — Components, decorators, modules, DI, reactivity, directives, pipes, i18n, devtools
- `@leroidespoissons/yaffa/router` — `Router`, `CurrentNavigation`, `parseQueryParams`, `<router-outlet>`, `<router-link>`
- `@leroidespoissons/yaffa/store` — Redux-style `Store`, `createStore`, `createAction`, `createReducer`, `combineReducers`, `createEntityAdapter`, `createSelector`, `createEffectAction`, `effectActionMiddleware`
- `@leroidespoissons/yaffa/http` — `HttpClient`, `HttpModule`, `HttpError`, auth middlewares, SSE `stream()`, caching, retries, OpenAPI 3.x schema validation
- `@leroidespoissons/yaffa/ws` — `WebSocketClient`, `WebSocketModule`, `scope()`, `bindStore()`, `toSignal()`, RPC, rooms, auto-reconnect, heartbeats
- `@leroidespoissons/yaffa/forms` — `Form`, `FormField`, `FormArray`, `Validators`, `zodValidator`, `valibotValidator`
- `@leroidespoissons/yaffa/testing` — `TestHarness`, `ComponentFixture`, `HttpTestingController`, `WsTestingController`
- `@leroidespoissons/yaffa/vite` — `YaffaPlugin`, `yaffaTestConfig`
