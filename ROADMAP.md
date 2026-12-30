# Yaffa Roadmap 3.0

## Core Runtime & Architecture
- [x] **Client bundle optimization**: It would be nice if we can split up the client bundle in multiple smaller chunks. They should be stable meaning that for the same input they result in the same output. That would be ideal as we can add a hash checksum and only update bundles which we actually need and can cache bundles which haven't been changed in builds
- [x] **In-Page DevTools Overlay**: Visual component tree, live state editor, route inspector, DI graph, and render profiler powered by `window.__YAFFA__`.

## Router & Data
- [x] **build-in websocket support**: next to HttpClient also have a WebsocketClient which handles back-and-forth between a ws server and connected components
- [x] **Auto-detect API routes**: generate api contracts based on an openApi schema or manual json schema (specify which fields are mandatory for generation so it can be strongly typed), when a user provides a schema api calls should be validated that they in fact follow the schema. Provide typesafe requests based on the schema

## Store
- [x] **Autoconnect on mount**: the injected store(s) automastically connect when the component mount and disconnect when it unmounts.
- [x] **Autotask**: Allow an effectAction to be called automatically when a store connects to a component (firstMountOnly / Always / AfterXAmountOfTime /  Conditional based on store content)
- [x] **Local sync**: Allow a store to connect to a local storage solution (localstorage, sessionstorage, write as json, custom solution) with (optional) conditional restore, finegrained control over when the sync happens (every change, onUnmount, specific condition), when to wipe to local storage (unMount, condition, after X time after last usage)


# Yaffa Roadmap 4.0

## Reactivity & Streams
- [ ] **Built-in Observables & `| async` Pipe**: Lightweight, zero-dependency `Observable<T>` / `Subject<T>` / `BehaviorSubject<T>` with composable `.pipe()` operators (`map`, `filter`, `scan`, `debounceTime`, `distinctUntilChanged`, `tap`, `take`, `startWith`), RxJS interop, and a template `| async` pipe with automatic unmount cleanup.

## Security & Compiler
- [ ] **`DomSanitizer` / Safe DOM Sinks**: Built-in sanitizer service and runtime guards for dangerous template sinks (`[innerHTML]`, `[outerHTML]`, `[srcdoc]`, `[href]`, and `javascript:` URLs) with explicit bypass helpers for trusted content.
- [ ] **Full `.ts`/`.html` Template Source Maps**: Emit accurate source maps from `YaffaPlugin` mapping compiled template/render code back to original `.ts` and `.html` locations for debugging and stack traces.

## Tooling & LSP
- [ ] **LSP Refactoring & VS Code TextMate Grammar**: Add rename symbol, find references, and code actions / quick-fixes to `yaffa-lsp`, plus a dedicated TextMate grammar in `vscode-yaffa` for full syntax highlighting of Yaffa template expressions and directives.

## Core Runtime, DI & Components
- [ ] **DI `multi: true` Providers & `@Optional()` Injection**: Support multi-provider token arrays (`multi: true`) and an `@Optional()` parameter/property decorator returning `undefined` instead of throwing when a dependency is not registered.
- [ ] **Generic `<portal>` Primitive**: Render child template content into an arbitrary target DOM node (e.g., `document.body` or a CSS selector) while preserving component reactivity, DI context, and unmount cleanup.

## Forms, Router & Real-Time
- [ ] **Forms Cross-Field Validators & `disabled` State**: Add group/form-level cross-field validation (e.g., password confirmation, date ranges) and first-class `disabled` control state propagation in reactive and template forms.
- [ ] **Router Hash Mode & Scroll Restoration**: Support hash-based routing (`#/...`) for static hosts without server rewrites, and restore per-history-entry scroll positions on back/forward navigation.
- [ ] **WebSocket Binary Frames & Heartbeat Pong-Timeout**: Add first-class `ArrayBuffer`/`Blob` binary frame handling and pong-timeout zombie-connection detection with automatic reconnect in `yaffa/ws`.

## Internationalization
- [ ] **i18n Pluralization & Lazy Locale Loading**: Support locale-aware pluralization via `Intl.PluralRules` and on-demand async loading of locale translation bundles.
- [ ] **JSON/XML translation files**: allow use of .json and .xml translation files with validation, can be defined per module so we don't have unnecessary translation baked in the client bundles.
- [ ] **Allow baked in translations**: If a developer does not wish to support live translations switching we want to offer a static bundle with translations baked in the components. Meaning a language switch does need to reload the full application.

## AI & Agent Ergonomics
- [ ] **Bundled `AGENTS.md` / `llms.txt` & Synced Package Docs**: Ship a concise, authoritative `AGENTS.md` / `llms.txt` (covering the template DSL, Angular/Vue → Yaffa differences, built-in components/directives/pipes, Store/HTTP/WS recipes, and `yaffa g` / `check` / `test` / `doctor` workflows) alongside an up-to-date `README.md` directly inside the published `@leroidespoissons/yaffa` npm package (`"files"`).
- [ ] **Scaffold Agent Guidance in `yaffa new` & `yaffa docs` CLI**: Generate a lightweight `AGENTS.md` pointer in newly scaffolded apps referencing `node_modules/@leroidespoissons/yaffa/AGENTS.md`, and add a `yaffa docs` / `yaffa llms` CLI command to print or query installed framework documentation.
- [ ] **"Did You Mean?" Compiler Diagnostics for Angular/Vue Syntax**: Emit targeted hints in `template-compiler` and `typecheck` when templates use common Angular/Vue false friends (`*ngIf`, `*ngFor`, `(click)`, `[(ngModel)]`, `v-if`) suggesting the Yaffa equivalents (`*if`, `*for`, `@click`, `[(value)]`).
