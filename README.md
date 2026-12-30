# Yaffa — Yet Another Frontend Framework Again

Yaffa is a lightweight, compiled TypeScript frontend framework that combines class-and-decorator ergonomics with **Proxy-based microtask reactivity and zero-VDOM surgical DOM updates**, compiled directly into native Web Components with Shadow DOM encapsulation.

It is HEAVILY inspired by Angular because I do like it the most of all the FE frameworks I've used so far.

**DISCLAIMER: THIS IS NOT MEANT AS A SERIOUS FRAMEWORK TO BE USED, THIS IS AN EXPERIMENT FOR MYSELF TO LEARN HOW THESE THINGS WORK. IT WILL NOT BE GOOD, PERFORMANCE WILL SUCK, BUGS WILL BE PLENTYFULL AND STUFF MIGHT JUST NOT WORK, _DO_ _NOT_ _USE_ _IN_ _PRODUCTION_**

_another disclaimer, although I started implementation fully myself I did need to use AI to help me with some parts (especially the compiler part) because I just couldn't figure it out_

## Core Architecture

- **Compile-Time DOM Generation (`@leroidespoissons/yaffa/vite`)**: A Vite plugin parses `@Component` decorators, external `.html` templates, and `.scss` stylesheets into direct DOM creation and update instructions, with `ts-morph` template typechecking, custom element validation, deterministic bundle splitting, and state-preserving HMR.
- **Proxy + Signal Reactivity & Batching (`@leroidespoissons/yaffa/core`)**: Deep Proxy wrappers and fine-grained signals (`ref()`, `derived()`, `effect()`, `resource()`) batch surgical DOM updates via `queueMicrotask`.
- **Modular Entry Points**: Cleanly separated sub-packages (`@leroidespoissons/yaffa/core`, `/router`, `/store`, `/http`, `/ws`, `/forms`, `/testing`, `/vite`) plus an integrated CLI (`yaffa`) and universal language server (`yaffa-lsp`).

## Documentation

Full guides, API references, and examples live in the **[Yaffa Wiki](https://github.com/LeRoiDesPoissons/yaffa/wiki)**:

- [Getting Started](https://github.com/LeRoiDesPoissons/yaffa/wiki/Getting-Started) (or see [quick-start.md](./quick-start.md))
- [Components & Templates](https://github.com/LeRoiDesPoissons/yaffa/wiki/Components-and-Templates)
- [Reactivity & Lifecycle](https://github.com/LeRoiDesPoissons/yaffa/wiki/Reactivity-and-Lifecycle)
- [Modules & Dependency Injection](https://github.com/LeRoiDesPoissons/yaffa/wiki/Modules-and-Dependency-Injection)
- [Routing](https://github.com/LeRoiDesPoissons/yaffa/wiki/Routing)
- [State Management (Store)](https://github.com/LeRoiDesPoissons/yaffa/wiki/State-Management-Store)
- [HTTP Client](https://github.com/LeRoiDesPoissons/yaffa/wiki/HTTP-Client) & [WebSockets](https://github.com/LeRoiDesPoissons/yaffa/wiki/WebSockets)
- [Reactive Forms](https://github.com/LeRoiDesPoissons/yaffa/wiki/Reactive-Forms) & [Pipes](https://github.com/LeRoiDesPoissons/yaffa/wiki/Pipes)
- [DevTools](https://github.com/LeRoiDesPoissons/yaffa/wiki/DevTools), [Testing](https://github.com/LeRoiDesPoissons/yaffa/wiki/Testing), [CLI & Vite Plugin](https://github.com/LeRoiDesPoissons/yaffa/wiki/CLI-and-Vite-Plugin), and [IDE Support & LSP](https://github.com/LeRoiDesPoissons/yaffa/wiki/IDE-Support)

> **CLI & AI Agents:** Run `npx yaffa docs` (or `npx yaffa docs list`) for the bundled developer/agent reference (`AGENTS.md`).

## License

[MIT](./LICENSE)
