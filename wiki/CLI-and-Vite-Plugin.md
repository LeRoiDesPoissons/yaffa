# CLI & Vite Plugin

## YAFFA CLI (`YAFFA`)

When `YAFFA` is installed, the `YAFFA` binary is available in `node_modules/.bin/YAFFA`.

### Project & Diagnostic Commands

| Command | Description |
| :--- | :--- |
| `YAFFA new <app-name>` | Scaffolds a new YAFFA application |
| `YAFFA dev` | Starts the Vite dev server |
| `YAFFA build` | Builds the application for production |
| `YAFFA test [--watch]` | Runs Vitest unit tests |
| `YAFFA check [--watch]` | Validates custom element tags and typechecks all component templates |
| `YAFFA doctor` | Verifies `src/`, `tsconfig.json`, `vite.config.ts`, and prints environment info |
| `YAFFA routes` | Scans `*.module.ts` files and prints the resolved route table |
| `YAFFA --version` | Prints the CLI version |

### Code Generation (`YAFFA g`)

```bash
YAFFA g component shared/modal       # .ts, .html, .scss, .spec.ts + auto-registers in declarations
YAFFA g service core/auth            # @Injectable() service + auto-registers in providers
YAFFA g store tasks/tasks            # Redux Store + auto-registers in providers
YAFFA g module admin                 # Feature @Module() with forChild()
YAFFA g pipe shared/truncate         # Custom @Pipe()
YAFFA g guard core/auth              # Route guard
YAFFA g resolver tasks/task          # Route data resolver
YAFFA g interceptor core/auth        # HTTP request interceptor
YAFFA g token core/api-url           # DI InjectionToken
```

Flags:
- `--dry-run` — Preview created/updated files without writing to disk
- `--skip-tests` — Omit `.spec.ts` when generating a component
- `--flat` — Generate component files directly in the target folder without a subfolder

## Vite Plugin (`YaffaPlugin`)

```typescript
import { YaffaPlugin } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [
    YaffaPlugin({
      typecheck: true // Set to false to skip ts-morph template typechecking during dev builds
    })
  ]
});
```

`YaffaPlugin` handles:
1. Babel transformation of `@Component()` and `@Injectable()` classes (injecting `static __inject` and constructor DI resolution).
2. Compiling `.html` templates into direct Shadow DOM `mount` and `update` functions.
3. Scoped `.scss`/`.css` stylesheet injection via Constructable `CSSStyleSheet` (`adoptedStyleSheets`) with `<style>` fallback.
4. Custom element tag validation with `line:column` diagnostics.
5. `ts-morph` control-flow template typechecking (`*if`/`*else`, `*for` with `index as i` and `trackBy`).
6. State-preserving Hot Module Replacement (HMR) when `.ts`, `.html`, or `.scss` files change.

## Browser Devtools (`window.__YAFFA__`)

When bootstrapped via `bootstrapModule()`, YAFFA attaches `window.__YAFFA__`:
- `window.__YAFFA__.components()` — Inspect all mounted component instances and their reactive state
- `window.__YAFFA__.injector` — Inspect the root `DIContainer`
- `window.__YAFFA__.pipes` — Inspect registered pipes
