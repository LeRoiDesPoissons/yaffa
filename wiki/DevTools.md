# In-Page DevTools Overlay & Time-Travel History

Yaffa ships a zero-dependency in-page DevTools overlay (`<devtools-overlay>`) powered by `window.__YAFFA__`. It is **strictly disabled in production builds** and can be configured to load only the inspection modules you need.

## Configuration

Call `configureDevTools()` (or `mountDevToolsOverlay()`) in your application entry point (e.g. `src/main.ts`):

```ts
import { bootstrapModule, configureDevTools } from '@leroidespoissons/yaffa/core';
import { AppModule } from './app.module';

configureDevTools({
  enabled: true,                                   // Toggle on/off in dev (never shown in production)
  modules: ['components', 'state', 'requests'],    // Or 'all' (default)
  maxHistory: 200,                                 // Max timeline entries to keep
});

bootstrapModule(AppModule);
```

### Production Safety

`configureDevTools()` and `attachDevtools()` check `isProductionEnvironment()` (`NODE_ENV === 'production'` or `import.meta.env.PROD === true`). In production builds:
- `<devtools-overlay>` is **never** mounted — even if `enabled: true` is passed.
- `window.__YAFFA__` is not attached.
- History and request recording no-op immediately.

## Available Modules

Pass `modules: 'all'` or any subset of:

| Module | What It Shows |
| :--- | :--- |
| `'components'` | Live mounted component tree with inline editable properties |
| `'state'` | Step-by-step data-flow timeline (`@@INIT`, store dispatches, component edits, requests) with JSON inspection |
| `'requests'` | HTTP (`HttpClient`) and WebSocket (`WebSocketClient`) traffic log with status codes, durations, and errors |
| `'routes'` | Current URL and query string inspector |
| `'di'` | Registered `Injector` providers |
| `'profiler'` | Per-component render counts, average render duration, and total render time |

## Time-Travel History (Back / Forward)

The overlay header includes **`◀` Back**, **`▶` Forward**, and **Clear** controls alongside a `Step X / Y` indicator:

- Every `Store.dispatch()` records `@@INIT` and each state transition with a `restore` callback.
- Stepping backward or forward restores previous/next store state snapshots via `store.replaceState()` and re-renders connected components.
- Clicking any row in the **State** tab jumps directly to that point in the timeline.

You can also control history from the browser console:

```js
window.__YAFFA__.history.state();
window.__YAFFA__.history.back();
window.__YAFFA__.history.forward();
window.__YAFFA__.history.jump(0);
window.__YAFFA__.history.clear();
```
