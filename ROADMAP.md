# Yaffa Roadmap 4.0

## Reactivity & Streams
- [ ] **Built-in Observables & `| async` Pipe**: Lightweight, zero-dependency `Observable<T>` / `Subject<T>` / `BehaviorSubject<T>` with composable `.pipe()` operators (`map`, `filter`, `scan`, `debounceTime`, `distinctUntilChanged`, `tap`, `take`, `startWith`), RxJS interop, and a template `| async` pipe with automatic unmount cleanup.

## Security & Compiler
- [ ] **`DomSanitizer` / Safe DOM Sinks**: Built-in sanitizer service and runtime guards for dangerous template sinks (`[innerHTML]`, `[outerHTML]`, `[srcdoc]`, `[href]`, and `javascript:` URLs) with explicit bypass helpers for trusted content.
- [ ] **Full `.ts`/`.html` Template Source Maps**: Emit accurate source maps from `YaffaPlugin` mapping compiled template/render code back to original `.ts` and `.html` locations for debugging and stack traces.
- [ ] **Typed `@Emit()` Template Events (`$event` / `CustomEvent<T>`)**: Type `$event` in `typecheck` and `yaffa-lsp` against the target component's `@Emit()` `Emitter<T>` payload (or unwrap `CustomEvent.detail` for `@Emit()` bindings) so passing `$event` instead of `$event.detail` is caught at compile time.

## Tooling & LSP
- [ ] **LSP Refactoring & VS Code TextMate Grammar**: Add rename symbol, find references, and code actions / quick-fixes to `yaffa-lsp`, plus a dedicated TextMate grammar in `vscode-yaffa` for full syntax highlighting of Yaffa template expressions and directives.
- [ ] **LSP Filesystem Watcher & `*if` Type Narrowing**: Watch project `src/` (`fs.watch` + `onDidChangeWatchedFiles`) in `yaffa-lsp` to auto-refresh the workspace index and re-publish `.html` diagnostics when `.ts` files are created, modified, or deleted outside the editor (e.g. via CLI generators, AI agents, or `git`), and narrow `*if` conditions in LSP template diagnostics to match `yaffa check`.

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
