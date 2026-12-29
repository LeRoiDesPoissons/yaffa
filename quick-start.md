## Quick start
### Quick Start with the CLI

Scaffold a new YAFFA project in seconds:
```bash
npx YAFFA new my-app
cd my-app
npm install
npm run dev
```

#### Project & Diagnostic Commands

```bash
YAFFA dev                            # Start the Vite dev server
YAFFA build                          # Build the app for production
YAFFA test                           # Run Vitest unit tests (--watch for watch mode)
YAFFA check [--watch]                # Validate & typecheck all component templates
YAFFA doctor                         # Verify tsconfig.json, vite.config.ts, and environment
YAFFA routes                         # Print resolved routes from *.module.ts files
YAFFA --version                      # Print CLI version
```

#### Generating Schematics (YAFFA g)

Generate components (with `.spec.ts`), services, feature modules, Redux stores, pipes, route guards, resolvers, HTTP interceptors, or DI tokens from your project root—YAFFA automatically imports and registers components, services, and stores into your nearest `*.module.ts`:
```bash
YAFFA g component shared/modal       # Creates .ts, .html, .scss, .spec.ts & adds to declarations
YAFFA g service core/auth            # Creates @Injectable() service & adds to providers
YAFFA g store tasks/tasks            # Creates Redux Store & adds to providers
YAFFA g module admin                 # Creates a feature @Module() with forChild()
YAFFA g pipe shared/truncate         # Creates a custom @Pipe()
YAFFA g guard core/auth              # Creates a route guard
YAFFA g resolver tasks/task          # Creates a route data resolver
YAFFA g interceptor core/auth        # Creates an HTTP request interceptor
YAFFA g token core/api-url           # Creates a typed InjectionToken
```

Flags: `--dry-run` (preview without writing), `--skip-tests` (omit `.spec.ts` on component), `--flat` (no subfolder on component).

### Manual Installation & Setup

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
    exclude: ['YAFFA']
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