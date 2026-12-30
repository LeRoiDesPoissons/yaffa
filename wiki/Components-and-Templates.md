# Components & Templates

Yaffa components are compiled at build time into native Web Components (`HTMLElement` subclasses) with open Shadow DOM encapsulation and direct, zero-VDOM DOM update functions.

## Defining a Component

```typescript
import { Component, Prop, Emit, Emitter } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'task-card',
  templateUrl: './task-card.component.html',
  styleUrl: './task-card.component.scss'
})
export class TaskCardComponent {
  @Prop() task!: { id: number; title: string; completed: boolean };
  @Emit() toggle = new Emitter<number>();
  @Emit() remove = new Emitter<number>();

  onToggle() {
    this.toggle.emit(this.task.id);
  }
}
```

> [!TIP]
> Custom element selectors must contain a hyphen (e.g. `app-header`, `task-card`). Every component used in a template must be listed in a `@Module({ declarations: [...] })`.

## Template Syntax Reference

### Text Interpolation & Pipes

```html
<h1>Hello, {{ user.name }}!</h1>
<p>Count: {{ items.length > 0 ? items.length : 'None' }}</p>
<p>Total: {{ price | currency:'EUR':'de-DE' }}</p>
<p>Title: {{ title | uppercase }}</p>
```

- Multiline interpolations, comparisons (`<`, `>`), backticks, and HTML entities (`&amp;`, `&nbsp;`, `&#39;`) are supported.

### Property & Attribute Bindings

```html
<!-- DOM property or child @Prop() binding -->
<task-card [task]="item"></task-card>
<button [disabled]="form.invalid">Submit</button>
<input [readonly]="isLocked" />

<!-- Explicit HTML attribute binding -->
<button [attr.aria-label]="buttonLabel" [attr.data-id]="item.id">Save</button>
```

### Event Bindings

```html
<!-- Method reference (automatically receives $event) -->
<button @click="submitTask">Add</button>

<!-- Explicit call with $event or arguments -->
<task-card @remove="handleRemove($event)"></task-card>
<button @click="setFilter('active')">Active</button>

<!-- Inline statements & arrow functions -->
<button @click="count++">Increment</button>
<button @click="() => select(item)">Select</button>
```

### Two-Way Binding & `@Model()`

```html
<input [(value)]="draftText" />
<input type="checkbox" [(checked)]="isDone" />

<!-- Custom component with @Model() count (or @Prop() count + @Emit() countChange) -->
<app-counter [(count)]="total"></app-counter>
```

Declare two-way bindable properties concisely with `@Model()`:

```typescript
import { Component, Model } from '@leroidespoissons/yaffa/core';

@Component({ selector: 'app-counter', templateUrl: './counter.component.html' })
export class CounterComponent {
  @Model() count = 0; // Automatically emits `countChange` when updated
}
```

### Template References (`#ref` & `@ViewChild()`)

Reference elements or child components directly from your component class:

```html
<input #searchInput type="text" placeholder="Search..." />
<button @click="focusSearch">Focus</button>
```

```typescript
import { Component, ViewChild } from '@leroidespoissons/yaffa/core';

@Component({ selector: 'search-bar', templateUrl: './search-bar.component.html' })
export class SearchBarComponent {
  @ViewChild('searchInput') searchInput!: HTMLInputElement;

  focusSearch() {
    this.searchInput?.focus();
  }
}
```

### Class & Style Bindings

```html
<button [class.active]="selectedFilter === 'all'">All</button>
<span [style.color]="statusColor" [style.background-color]="bgColor">Status</span>
```

### Conditionals (`*if` / `*else`)

```html
<p *if="state.loading">Loading tasks...</p>
<p *else>Loaded {{ state.items.length }} tasks.</p>
```

### Keyed & Nested Loops (`*for`)

```html
<ul>
  <task-card
    *for="item of state.items; index as i; trackBy: item.id"
    [task]="item"
    [attr.data-index]="i">
  </task-card>
</ul>
```

Nested `*for` loops automatically isolate their keyed DOM pools per outer row:

```html
<section *for="group of groups; trackBy: group.id">
  <h3>{{ group.name }}</h3>
  <span *for="tag of group.tags; trackBy: tag">{{ tag }}</span>
</section>
```

### Inline SVG

`<svg>` and its child elements are automatically created with `document.createElementNS('http://www.w3.org/2000/svg', ...)` while preserving camelCase SVG tag names.

## Content Projection (`<slot>`)

```html
<!-- ui-card.component.html -->
<div class="card">
  <header><slot name="header"></slot></header>
  <div class="body"><slot></slot></div>
</div>
```

```html
<ui-card>
  <span slot="header">My Tasks</span>
  <p>Projected body content</p>
</ui-card>
```

## Host Bindings & Host Listeners

Use `@Reflect()` and `@On()` to bind state and listeners directly to the component's host element:

```typescript
import { Component, Reflect, On } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'app-pill',
  templateUrl: './pill.component.html'
})
export class PillComponent {
  @Reflect('class.selected') selected = false;
  @Reflect('attr.aria-pressed') pressed = false;
  @Reflect('style.opacity') opacity = '1';

  @On('click')
  toggle() {
    this.selected = !this.selected;
    this.pressed = this.selected;
  }
}
```


## Directives (`@Directive` & `use:<name>`)

Attach reusable DOM behaviors to any element without wrapper components:

```html
<div use:clickOutside="closeMenu" use:trapFocus="isOpen">
  <input use:autofocus type="text" />
  <button use:tooltip="'Save changes'">Save</button>
</div>
```

Built-in directives: `clickOutside`, `tooltip`, `autofocus`, `trapFocus`, and `intersectionObserver`.

Create custom directives with `@Directive({ name })` or `registerDirective(name, fn)`:

```ts
import { Directive } from '@leroidespoissons/yaffa/core';

@Directive({ name: 'highlight' })
export class HighlightDirective {
  onMount(el: HTMLElement, color: string) {
    el.style.backgroundColor = color || 'yellow';
  }
  onUpdate(el: HTMLElement, color: string) {
    el.style.backgroundColor = color || 'yellow';
  }
}
```


## Extended Control Flow (`*else-if`, `*switch`, `*empty`)

```html
<!-- Chained conditionals -->
<p *if="status === 'loading'">Loading...</p>
<p *else-if="status === 'error'">Something went wrong</p>
<p *else>Ready</p>

<!-- Switch / Case / Default -->
<div *switch="role">
  <span *case="'admin'">Administrator</span>
  <span *case="'editor'">Editor</span>
  <span *default>Viewer</span>
</div>

<!-- *for with *empty fallback -->
<ul>
  <li *for="item of items; trackBy: item.id">{{ item.name }}</li>
  <li *empty>No items found.</li>
</ul>
```


## Built-in Modal & Tooltip (`<modal-dialog>`, `<tooltip-overlay>`)

Both elements portal their overlay UI into `document.body` so they escape Shadow DOM and `overflow: hidden` containers:

```html
<tooltip-overlay text="Opens confirmation dialog">
  <button @click="showModal = true">Delete</button>
</tooltip-overlay>

<modal-dialog [open]="showModal" title="Confirm Delete" @close="showModal = false">
  <p>Are you sure you want to delete this item?</p>
</modal-dialog>
```


## Shared Constructable Stylesheets (`adoptedStyleSheets`)

Share global theme tokens or utility CSS across every Shadow DOM component without duplicating `<style>` tags:

```ts
import { createStyleSheet, registerSharedStyles } from '@leroidespoissons/yaffa/core';

const theme = createStyleSheet(`
  :host { font-family: system-ui, sans-serif; }
  .btn { padding: 6px 12px; border-radius: 6px; }
`);

registerSharedStyles(theme);
```


## Deferred Rendering (`*defer`)

Defer mounting below-the-fold or heavy components until `viewport`, `idle`, or `interaction`:

```html
<analytics-chart *defer="viewport"></analytics-chart>
<activity-feed *defer="idle"></activity-feed>
<rich-editor *defer="interaction"></rich-editor>
```
