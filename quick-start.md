## Quick start
### Quick Start with the CLI

Scaffold a new Yaffa project in seconds:
```bash
npx yaffa new my-app
cd my-app
npm install
npm run dev
```

#### Project & Diagnostic Commands

```bash
yaffa dev                            # Start the Vite dev server
yaffa build                          # Build the app for production
yaffa test                           # Run Vitest unit tests (--watch for watch mode)
yaffa check [--watch]                # Validate & typecheck all component templates
yaffa doctor                         # Verify tsconfig.json, vite.config.ts, and environment
yaffa routes                         # Print resolved routes & sync src/yaffa-routes.d.ts
yaffa api:sync <file-or-url>         # Generate src/yaffa-api.d.ts from an OpenAPI 3.x spec
yaffa docs [topic|list]              # Print bundled Yaffa agent/developer reference (AGENTS.md)
yaffa llms                           # Print concise LLM index (llms.txt)
yaffa setup-ide                      # Install Yaffa VS Code extension for template IntelliSense
yaffa --version                      # Print CLI version
```

#### Generating Schematics (yaffa g)

Generate components (with `.spec.ts`), services, feature modules, Redux stores, pipes, route guards, resolvers, HTTP interceptors, or DI tokens from your project root. Yaffa automatically imports and registers components, services, and stores into your nearest `*.module.ts`:
```bash
yaffa g component shared/modal       # Creates .ts, .html, .scss, .spec.ts & adds to declarations
yaffa g service core/auth            # Creates @Injectable() service & adds to providers
yaffa g store tasks/tasks            # Creates Redux Store & adds to providers
yaffa g module admin                 # Creates a feature @Module() with forChild()
yaffa g pipe shared/truncate         # Creates a custom @Pipe()
yaffa g guard core/auth              # Creates a route guard
yaffa g resolver tasks/task          # Creates a route data resolver
yaffa g interceptor core/auth        # Creates an HTTP request interceptor
yaffa g token core/api-url           # Creates a typed InjectionToken
```

Flags: `--dry-run` (preview without writing), `--skip-tests` (omit `.spec.ts` on component), `--flat` (no subfolder on component).

### Manual Installation & Setup

#### 0. Configure GitHub Packages Registry (`.npmrc`)

`@leroidespoissons/yaffa` is published to GitHub Packages. Add a `.npmrc` file in your project root (`yaffa new` creates this automatically):

```ini
@leroidespoissons:registry=https://npm.pkg.github.com
```

#### 1. Configure tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "experimentalDecorators": true,
    "useDefineForClassFields": false
  },
  "include": ["src"]
}
```

#### 2. Configure vite.config.ts (with Dev Proxy)

```typescript
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [YaffaPlugin()],
  optimizeDeps: {
    exclude: ['@leroidespoissons/yaffa']
  },
  server: {
    proxy: {
      '/api': {
        target: 'https://your-api-domain.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  },
  test: yaffaTestConfig()
});
```