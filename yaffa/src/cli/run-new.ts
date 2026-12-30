import fs from 'node:fs';
import path from 'node:path';

const colors = {
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function writeFile(filePath: string, content: string, dryRun: boolean) {
  const rel = path.relative(process.cwd(), filePath);
  if (dryRun) {
    console.log(`  ${colors.yellow('DRY-RUN CREATE')} ${rel}`);
    return;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content.trimStart(), 'utf-8');
  console.log(`  ${colors.green('CREATE')} ${rel}`);
}

import { fileURLToPath } from 'node:url';

function getCurrentYaffaVersion(): string {
  try {
    const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

export function runNew(appName?: string, dryRun = false) {
  if (!appName) {
    console.error(`\nUsage: ${colors.cyan('yaffa new <app-name> [--dry-run]')}\n`);
    process.exit(1);
  }

  const root = path.resolve(process.cwd(), appName);
  const pkgName = path.basename(root) || 'yaffa-app';
  const safePkgName = JSON.stringify(pkgName);
  const safeTitle = escapeHtml(pkgName);
  const safeTsTitle = JSON.stringify(pkgName);
  const yaffaVersion = getCurrentYaffaVersion();
  console.log(`\n${colors.bold(colors.cyan('Yaffa CLI'))} — Creating ${appName}\n`);

  writeFile(
    path.join(root, 'package.json'),
    `{
  "name": ${safePkgName},
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "yaffa dev",
    "build": "yaffa build",
    "test": "yaffa test",
    "check": "yaffa check",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@leroidespoissons/yaffa": "^${yaffaVersion}"
  },
  "devDependencies": {
    "happy-dom": "21.0.4",
    "sass": "2.3.0",
    "typescript": "7.1.2",
    "vite": "8.4.6",
    "vitest": "5.1.2"
  }
}\n`,
    dryRun
  );

  writeFile(
    path.join(root, '.npmrc'),
    `@leroidespoissons:registry=https://npm.pkg.github.com\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'tsconfig.json'),
    `{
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
}\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'vite.config.ts'),
    `/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [YaffaPlugin()],
  optimizeDeps: {
    exclude: ['@leroidespoissons/yaffa']
  },
  test: yaffaTestConfig()
});\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'index.html'),
    `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
  </head>
  <body>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'src/main.ts'),
    `import { bootstrapModule } from '@leroidespoissons/yaffa/core';
import { AppModule } from './app.module';

bootstrapModule(AppModule, 'body');\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'src/app.module.ts'),
    `import { Module } from '@leroidespoissons/yaffa/core';
import { AppComponent } from './app.component';

@Module({
  declarations: [AppComponent],
  bootstrap: AppComponent
})
export class AppModule {}\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'src/app.component.ts'),
    `import { Component } from '@leroidespoissons/yaffa/core';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  title = ${safeTsTitle};
}\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'src/app.component.html'),
    `<main>
  <h1>Welcome to {{ title }}</h1>
</main>\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'src/app.component.scss'),
    `main {
  font-family: system-ui, sans-serif;
  padding: 2rem;
}\n`,
    dryRun
  );

  writeFile(
    path.join(root, 'AGENTS.md'),
    `# Agent Instructions (${pkgName})

This application uses the **Yaffa** framework (\`@leroidespoissons/yaffa\`).

- **Read the framework reference first**: \`node_modules/@leroidespoissons/yaffa/AGENTS.md\` (or run \`npx yaffa docs\` / \`npx yaffa docs list\`).
- **Key syntax differences from Angular/Vue**:
  - Events: \`@click="handler()"\` (NOT \`(click)\`)
  - Conditionals & loops: \`*if\` / \`*else-if\` / \`*else\`, \`*for="x of xs; index as i; trackBy: x.id"\` + \`*empty\`, \`*switch\` / \`*case\` / \`*default\` (NOT \`*ngIf\` / \`*ngFor\`)
  - Two-way binding: \`[(value)]="prop"\` or \`[formControl]="form.controls.field"\` (NOT \`[(ngModel)]\`)
  - Decorators & hooks: \`@Prop()\`, \`@Emit()\`, \`@Model()\`, \`onMount()\`, \`onChanges()\`, \`onUnmount()\`
  - Stores auto-connect on mount and auto-disconnect on unmount when injected as component fields.
- **Verification loop**:
  1. Scaffold with \`npx yaffa g component|service|store|module <path/name>\`
  2. Validate templates & types with \`npx yaffa check\`
  3. Run tests with \`npx yaffa test\` (query \`fixture.shadowRoot\` for Shadow DOM)
`,
    dryRun
  );
}
