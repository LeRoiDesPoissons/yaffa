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
