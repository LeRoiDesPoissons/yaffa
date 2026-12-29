# Yaffa Roadmap

Future features and enhancements identified for Yaffa.

## Component & Template Ergonomics
- [ ] **Directives (`@Directive`)** — Reusable DOM behaviors (`clickOutside`, `tooltip`, `autofocus`, `trapFocus`, `intersectionObserver`) attachable to any element without wrapper components.
- [ ] **Additional Control Flow** — `*else-if`, `*switch` / `*case`, and `*for` empty state fallback.
- [ ] **Transitions & Animations** — Enter/leave CSS class hooks or Web Animations API helpers for `*if` and `*for` items.
- [ ] **Portals / Teleport (`<yaffa-portal to="body">`)** — Render modals, dropdowns, and tooltips outside Shadow DOM and `overflow: hidden` containers.
- [ ] **Slot Change Events (`@SlotChange`)** — Reactive slot queries and change notifications for compound components (tabs, accordions, cards).
- [ ] **Host Bindings (`@HostBinding` / `@HostListener`)** — Bind classes, attributes, ARIA roles, or events directly onto `:host`.
- [ ] **Shared Constructable Stylesheets (`adoptedStyleSheets`)** — Share theme and utility CSS across Shadow DOM instances without duplicating `<style>` tags.

## Core Runtime & Architecture
- [ ] **Error Boundaries (`<error-boundary>` / `@ErrorBoundary`)** — Catch template and lifecycle errors in a subtree and render fallback UI.
- [ ] **Suspense & Async Boundaries (`<yaffa-suspense>`)** — Coordinate loading and error states across multiple `resource()` calls or lazy components.
- [ ] **Deferred Rendering (`*defer`)** — Defer loading and mounting below-the-fold components until viewport entry, idle time, or interaction.
- [ ] **SSR + Declarative Shadow DOM Hydration** — Server-render `<template shadowrootmode="open">` and hydrate client-side without recreating DOM nodes.
- [ ] **Direct Fine-Grained DOM Updaters** — Bind `ref()` / `derived()` reads directly to individual text/attribute updaters to bypass component-wide dirty checks.
- [ ] **Component-Scoped DI (`providers` on `@Component`)** — Hierarchical service instances scoped to a component subtree and disposed on unmount.
- [ ] **Built-in i18n** — Locale-aware `date`, `currency`, `number`, and `translate` pipes with reactive locale switching.
- [ ] **In-Page DevTools Overlay** — Visual component tree, live state editor, route inspector, DI graph, and render profiler powered by `window.__YAFFA__`.

## Forms, Router & Data
- [ ] **Forms**: Async validators, `FormArray`, `touched`/`dirty`/`submitted` states, and Zod/Valibot schema adapters.
- [ ] **Router**: Route-level error/loading boundaries, typed query param schemas, and `<router-link prefetch="hover">`.
- [ ] **HTTP / `resource()`**: In-flight GET deduplication, stale-while-revalidate caching, and automatic `AbortController` cancellation on unmount.
