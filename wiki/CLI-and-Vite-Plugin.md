# CLI & Vite Plugin

## Yaffa CLI (`yaffa`)

When `@leroidespoissons/yaffa` is installed, the `yaffa` binary is available in `node_modules/.bin/yaffa` and the bundled VS Code extension is auto-installed via `postinstall` (skip with `YAFFA_SKIP_IDE_SETUP=1`).

### Project & Diagnostic Commands

| Command | Description |
| :--- | :--- |
| `yaffa new <app-name>` | Scaffolds a new Yaffa application (including `.npmrc` and `AGENTS.md`) |
| `yaffa dev` | Starts the Vite dev server |
| `yaffa build` | Builds the application for production |
| `yaffa test [--watch]` | Runs Vitest unit tests |
| `yaffa check [--watch]` | Validates custom element tags and typechecks all component templates |
| `yaffa doctor` | Verifies `src/`, `tsconfig.json`, `vite.config.ts`, and prints environment info |
| `yaffa routes` | Scans `*.module.ts` files, prints the resolved route table, and syncs `src/yaffa-routes.d.ts` |
| `yaffa api:sync <file-or-url>` | Generates `src/yaffa-api.d.ts` from an OpenAPI 3.x spec (including `x-yaffa-ws`) |
| `yaffa docs [topic\|list]` | Prints the bundled Yaffa agent/developer reference (`AGENTS.md`) |
| `yaffa llms` | Prints the concise LLM index (`llms.txt`) |
| `yaffa setup-ide` | Installs the bundled Yaffa VS Code extension for `.component.html` IntelliSense & JSDoc hover |
| `yaffa --version` | Prints the CLI version |

### Code Generation (`yaffa g`)

```bash
yaffa g component shared/modal       # .ts, .html, .scss, .spec.ts + auto-registers in declarations
yaffa g service core/auth            # @Injectable() service + auto-registers in providers
yaffa g store tasks/tasks            # Redux Store + auto-registers in providers
yaffa g module admin                 # Feature @Module() with forChild()
yaffa g pipe shared/truncate         # Custom @Pipe()
yaffa g guard core/auth              # Route guard
yaffa g resolver tasks/task          # Route data resolver
yaffa g interceptor core/auth        # HTTP request interceptor
yaffa g token core/api-url           # DI InjectionToken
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
      typecheck: true,        // Set to false to skip ts-morph template typechecking during dev builds
      optimizeBundle: true,   // Deterministic chunk splitting (yaffa-runtime, vendor)
      manifest: true,         // Emit dist/yaffa-manifest.json with SHA-256 integrity hashes
      apiSchema: './openapi.json', // Optional: auto-sync src/yaffa-api.d.ts on build
      syncApiOnDev: false     // Optional: also sync apiSchema on `vite dev`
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

When bootstrapped via `bootstrapModule()`, Yaffa attaches `window.__YAFFA__`:
- `window.__YAFFA__.components()` — Inspect all mounted component instances and their reactive state
- `window.__YAFFA__.injector` — Inspect the root `DIContainer`
- `window.__YAFFA__.pipes` — Inspect registered pipes


## Client Bundle Optimization & Integrity Manifest

`YaffaPlugin()` automatically configures production builds for deterministic chunk splitting and long-term caching:
- Splits `@leroidespoissons/yaffa` into `yaffa-runtime-[hash].js` and third-party `node_modules` into `vendor-[hash].js`
- Emits `dist/yaffa-manifest.json` containing deterministic SHA-256 `integrity` checksums and byte sizes for every emitted chunk and asset
- Opt out with `YaffaPlugin({ optimizeBundle: false, manifest: false })`
