# Yaffa — Yet Another Frontend Framework Again Wiki

Welcome to the official documentation wiki for **Yaffa**, a lightweight, compiled TypeScript frontend framework built on native Web Components, Shadow DOM encapsulation, Proxy + fine-grained reactivity, and zero-VDOM surgical DOM updates.

> [!NOTE]
> Yaffa is an experimental framework inspired by Angular's class-and-decorator architecture, designed to be small, readable, and easy to hack on.

## Documentation Map

| Guide | Topics Covered |
| :--- | :--- |
| [[Getting-Started]] | CLI scaffolding, manual Vite + TypeScript setup, project structure |
| [[Components-and-Templates]] | `@Component`, Shadow DOM, `<slot>`, template syntax, `@Prop`, `@Emit`, `@Reflect`, `@On` |
| [[Reactivity-and-Lifecycle]] | Proxy reactivity, `ref()`, `derived()`, `effect()`, `resource()`, `OnMount`, `OnChanges`, `OnUnmount`, `@Observe` |
| [[Modules-and-Dependency-Injection]] | `@Module`, `bootstrapModule`, `forChild`, `@Injectable`, `InjectionToken`, `DIContainer` |
| [[Routing]] | `Router`, `CurrentNavigation`, `<router-outlet>`, `<router-link>`, query params, guards, resolvers, lazy loading |
| [[State-Management-Store]] | `Store`, `createStore`, `effectActionMiddleware`, `createEffectAction`, `store.connect()` |
| [[HTTP-Client]] | `HttpClient`, interceptors, retries, hierarchical `CacheKey` caching, OpenAPI 3.x schema validation & `yaffa api:sync` |
| [[WebSockets]] | `@leroidespoissons/yaffa/ws` `WebSocketClient`, auto-reconnect, heartbeats, outbound queue, schema validation |
| [[Reactive-Forms]] | `Form`, `FormField`, `Validators`, `[formControl]` binding |
| [[Pipes]] | Built-in pipes (`uppercase`, `lowercase`, `json`, `currency`, `date`) and custom `@Pipe()` |
| [[DevTools]] | Configurable `<devtools-overlay>`, production safety, selective modules, request log, time-travel history |
| [[Testing]] | `TestHarness`, `ComponentFixture`, mocking providers, querying Shadow DOM in Vitest |
| [[CLI-and-Vite-Plugin]] | `yaffa` CLI commands, schematics, `YaffaPlugin()`, template typechecking, HMR, devtools |
| [[IDE-Support]] | VS Code extension (`yaffa setup-ide`) and universal `yaffa-lsp` server for Neovim, Zed, Helix, JetBrains |

## Package Entry Points

- `@leroidespoissons/yaffa/core` — Components, decorators, modules, DI, reactivity, pipes, devtools
- `@leroidespoissons/yaffa/router` — `Router`, `CurrentNavigation`, `<router-outlet>`, `<router-link>`
- `@leroidespoissons/yaffa/store` — Redux-style `Store`, `createStore`, `createEffectAction`, `effectActionMiddleware`
- `@leroidespoissons/yaffa/http` — `HttpClient`, `HttpError`, interceptors, caching, retries, OpenAPI 3.x schema validation
- `@leroidespoissons/yaffa/ws` — `WebSocketClient`, auto-reconnect, heartbeats, outbound message queue
- `@leroidespoissons/yaffa/forms` — `Form`, `FormField`, `Validators`
- `@leroidespoissons/yaffa/testing` — `TestHarness`, `ComponentFixture`
- `@leroidespoissons/yaffa/vite` — `YaffaPlugin`, `yaffaTestConfig`
