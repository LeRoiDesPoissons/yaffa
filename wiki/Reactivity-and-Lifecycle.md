# Reactivity & Lifecycle

Yaffa combines **Proxy-based component reactivity** with **fine-grained reactive primitives** (`ref`, `derived`, `effect`, `resource`) and microtask batching.

## Component Proxy Reactivity

Every `@Component()` instance is wrapped in a deep reactive `Proxy` (`this.__proxy`). Mutating properties or nested objects/arrays inside component methods automatically schedules a batched DOM update via `queueMicrotask`:

```typescript
export class CounterComponent {
  count = 0;
  items: string[] = [];

  increment() {
    this.count++;
    this.items.push(`Item ${this.count}`);
    // Both mutations coalesce into a single microtask DOM update
  }
}
```

## Fine-Grained Reactive Primitives

Import from `@leroidespoissons/yaffa/core`:

### `ref(initialValue)`

```typescript
import { ref } from '@leroidespoissons/yaffa/core';

const count = ref(0);
count();                 // 0 (tracked read)
count.value;             // 0 (tracked getter)
count.set(5);            // notifies subscribers
count.update(n => n + 1); // 6
```

### `derived(compute)`

Lazily evaluated, memoized computed value. Automatically cleans up stale conditional dependencies:

```typescript
import { ref, derived } from '@leroidespoissons/yaffa/core';

const price = ref(20);
const qty = ref(3);
const total = derived(() => price() * qty());
```

### `effect(fn)`

Runs immediately and re-runs whenever tracked dependencies change. Returns a `stop()` function that disposes the effect and unsubscribes from all dependencies:

```typescript
import { effect } from '@leroidespoissons/yaffa/core';

const stop = effect(() => {
  console.log('Total is now:', total());
  return () => console.log('Cleaning up previous run');
});

stop(); // Unsubscribes and runs final cleanup
```

### `resource(fetcher, immediate?)`

Manages async data with reactive `data()`, `loading()`, `error()`, `reload()`, and `abort()`:

```typescript
import { resource } from '@leroidespoissons/yaffa/core';

const users = resource(signal => http.get<User[]>('/users', { signal }));
// users.loading(), users.data(), users.error()
// users.reload(), users.abort()
```

### `batch(fn)` & `untracked(fn)`

Coalesce multiple signal writes into a single notification pass with `batch()`, or read signals inside an `effect()` / `derived()` without tracking them as dependencies using `untracked()`:

```typescript
import { ref, batch, untracked } from '@leroidespoissons/yaffa/core';

const first = ref('Ada');
const last = ref('Lovelace');

batch(() => {
  first.set('Grace');
  last.set('Hopper');
}); // Subscribers run once

const snapshot = untracked(() => first());
```

### `toSignal(host, source, options)`

Bridge any subscribable source (such as WebSocket streams or custom observables) into a read-only signal with automatic cleanup when `host` unmounts:

```typescript
import { toSignal } from '@leroidespoissons/yaffa/core';

messages = toSignal(this, chatStream$, {
  initialValue: [] as string[],
  accumulate: (all, next) => [...all, next]
});
```

## Component Lifecycle Hooks

Implement `OnChanges`, `OnMount`, and `OnUnmount` from `@leroidespoissons/yaffa/core`:

```typescript
import { Component, Prop, Observe, OnChanges, OnMount, OnUnmount, SimpleChange } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'user-profile',
  templateUrl: './user-profile.component.html'
})
export class UserProfileComponent implements OnChanges, OnMount, OnUnmount {
  @Prop() userId = '';

  onChanges(changes: Record<string, SimpleChange>) {
    // Runs before onMount() on initial attachment and whenever @Prop() inputs change
    console.log('userId changed:', changes.userId?.prev, '->', changes.userId?.current);
  }

  onMount() {
    // Runs when attached to the DOM (and again if re-attached via *if)
  }

  @Observe('userId')
  onUserIdChanged(next: string, prev: string) {
    // Fires on both internal writes and parent @Prop() updates
  }

  onUnmount() {
    // Runs when removed from the DOM; reactive subscriptions & store connections are cleaned up automatically
  }
}
```


## Error Boundaries (`<error-boundary>` & `@ErrorBoundary`)

Catch mount/update/lifecycle errors in any descendant subtree without crashing the entire app:

```html
<error-boundary fallback="Failed to load widget.">
  <unstable-widget></unstable-widget>
  <div slot="fallback">Custom fallback UI</div>
</error-boundary>
```

Or handle errors directly in a parent component with `@ErrorBoundary()`:

```ts
@ErrorBoundary()
onChildError(error: unknown) {
  this.errorMessage = error instanceof Error ? error.message : String(error);
}
```


## Suspense & Async Boundaries (`<suspense-boundary>`)

Coordinate loading and error states across one or more `resource()` handles:

```html
<suspense-boundary [resources]="[userResource, tasksResource]">
  <div slot="fallback">Loading dashboard...</div>
  <div slot="error">Could not load dashboard data.</div>
  <dashboard-panel></dashboard-panel>
</suspense-boundary>
```


## Direct Fine-Grained DOM Updaters

Signal interpolations like `{{ count() }}` or `{{ doubled() }}` are compiled directly into `this.__bindEffect(...)` updaters so changing a `ref()` updates only that `Text` node without running a component-wide dirty check. You can also use `bindText()`, `bindAttr()`, and `bindProp()` directly from `@leroidespoissons/yaffa/core`.
