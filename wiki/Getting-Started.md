# Getting Started

This guide covers scaffolding a new Yaffa app with the CLI or configuring an existing Vite + TypeScript project manually.

## Quick Start with the CLI

```bash
npx yaffa new my-app
cd my-app
npm install
yaffa dev
```

Verify your project configuration at any time with:

```bash
yaffa doctor
```

## Manual Setup

### 0. GitHub Packages Registry (`.npmrc`)

`@leroidespoissons/yaffa` is published to GitHub Packages. Add a `.npmrc` file in your project root (`yaffa new` creates this automatically):

```ini
@leroidespoissons:registry=https://npm.pkg.github.com
```

### 1. TypeScript Configuration (`tsconfig.json`)

Enable `experimentalDecorators` and disable `useDefineForClassFields` so class fields do not overwrite `@Prop()` and `@Emit()` prototype accessors:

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

### 2. Vite & Vitest Configuration (`vite.config.ts`)

Register `YaffaPlugin()` and exclude `@leroidespoissons/yaffa` from `optimizeDeps` so singleton registries (`Injector`, `Router`, `pipeRegistry`) are never duplicated during dev pre-bundling (install `sass` if using `.scss` stylesheets):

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
        target: 'https://api.example.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  },
  test: yaffaTestConfig()
});
```

### 3. Bootstrap Entrypoint (`src/main.ts`)

```typescript
import { bootstrapModule } from '@leroidespoissons/yaffa/core';
import { AppModule } from './app.module';

bootstrapModule(AppModule, 'body');
```

## Recommended Project Layout

```text
src/
├── main.ts
├── app.module.ts
├── app.component.ts
├── app.component.html
├── app.component.scss
├── core/
│   └── api.service.ts
├── shared/
│   └── ui-card/
│       ├── ui-card.component.ts
│       ├── ui-card.component.html
│       └── ui-card.component.scss
└── tasks/
    ├── tasks.module.ts
    ├── task.store.ts
    └── components/
        └── task-list/
```

Next: [[Components-and-Templates]]
