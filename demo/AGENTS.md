# Agent Instructions (demo)

This application uses the **Yaffa** framework (`@leroidespoissons/yaffa`).

- **Read the framework reference first**: `node_modules/@leroidespoissons/yaffa/AGENTS.md` (or run `npx yaffa docs` / `npx yaffa docs list`).
- **Key syntax differences from Angular/Vue**:
  - Events: `@click="handler()"` (NOT `(click)`)
  - Conditionals & loops: `*if` / `*else-if` / `*else`, `*for="x of xs; index as i; trackBy: x.id"` + `*empty`, `*switch` / `*case` / `*default` (NOT `*ngIf` / `*ngFor`)
  - Two-way binding: `[(value)]="prop"` or `[formControl]="form.controls.field"` (NOT `[(ngModel)]`)
  - Decorators & hooks: `@Prop()`, `@Emit()`, `@Model()`, `onMount()`, `onChanges()`, `onUnmount()`
  - Stores auto-connect on mount and auto-disconnect on unmount when injected as component fields.
- **Verification loop**:
  1. Scaffold with `npx yaffa g component|service|store|module <path/name>`
  2. Validate templates & types with `npx yaffa check`
  3. Run tests with `npx yaffa test` (query `fixture.shadowRoot` for Shadow DOM)
