# Yaffa Roadmap 2.0

Future features and enhancements identified for Yaffa.

## Component & Template Ergonomics
- [x] **Directives (`@Directive`)** — Reusable DOM behaviors (`clickOutside`, `tooltip`, `autofocus`, `trapFocus`, `intersectionObserver`) attachable to any element without wrapper components.
- [x] **Additional Control Flow** — `*else-if`, `*switch` / `*case`, and `*for` empty state fallback.
- [x] **Build in modal / tooltip** — Render modals, and tooltips outside Shadow DOM and `overflow: hidden` containers.
- [x] **Shared Constructable Stylesheets (`adoptedStyleSheets`)** — Share theme and utility CSS across Shadow DOM instances without duplicating `<style>` tags.

## Core Runtime & Architecture
- [x] **Error Boundaries (`<error-boundary>` / `@ErrorBoundary`)** — Catch template and lifecycle errors in a subtree and render fallback UI.
- [x] **Suspense & Async Boundaries (`<suspense-boundary>`)** — Coordinate loading and error states across multiple `resource()` calls or lazy components.
- [x] **Deferred Rendering (`*defer`)** — Defer loading and mounting below-the-fold components until viewport entry, idle time, or interaction.
- [x] **Direct Fine-Grained DOM Updaters** — Bind `ref()` / `derived()` reads directly to individual text/attribute updaters to bypass component-wide dirty checks.
- [x] **Component-Scoped DI (`providers` on `@Component`)** — Hierarchical service instances scoped to a component subtree and disposed on unmount.
- [x] **Built-in i18n** — Locale-aware `date`, `currency`, `number`, and `translate` pipes with reactive locale switching.

## Forms, Router & Data
- [x] **Forms**: Async validators, `FormArray`, `touched`/`dirty`/`submitted` states, and Zod/Valibot schema adapters.
- [x] **Router**: Route-level error/loading boundaries, typed query param schemas, and `<router-link prefetch="hover">`.
- [x] **HTTP / `resource()`**: In-flight GET deduplication, stale-while-revalidate caching, and automatic `AbortController` cancellation on unmount.

# Yaffa Roadmap 3.0

## Core Runtime & Architecture
- [ ] **SSR + Declarative Shadow DOM Hydration** — Server-render `<template shadowrootmode="open">` and hydrate client-side without recreating DOM nodes.
- [ ] **In-Page DevTools Overlay** — Visual component tree, live state editor, route inspector, DI graph, and render profiler powered by `window.__YAFFA__`.

## Router & Data
- [ ] **build-in websocket support**: next to HttpClient also have a WebsocketClient which handles back-and-forth between a ws server and connected components
- [ ] **Auto-detect API routes**: generate api contracts based on an openApi schema or manual json schema (specify which fields are mandatory for generation so it can be strongly typed), when a user provides a schema api calls should be validated that they in fact follow the schema. Provide typesafe requests based on the schema
