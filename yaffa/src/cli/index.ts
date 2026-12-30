#!/usr/bin/env node
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runCheck, runCheckWatch } from './run-check';
import { runDoctor } from './run-doctor';
import { runGenerate } from './run-generate';
import { runNew } from './run-new';
import { runRoutes } from './run-routes';
import { runToolCommand } from './run-script';
import { runSetupIde } from './run-setup-ide';
import { runApiSync } from './run-api-sync';
import { runDocs } from './run-docs';

const YAFFA_VERSION = (() => {
  try {
    const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

const colors = {
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`
};

export function runCli(argv = process.argv) {
  const args = argv.slice(2);

  // Forward pass-through commands immediately so flags like `yaffa dev --help` reach vite/vitest
  if (args[0] === 'dev') {
    process.exit(runToolCommand('vite', args.slice(1)));
  } else if (args[0] === 'build') {
    process.exit(runToolCommand('vite', ['build', ...args.slice(1)]));
  } else if (args[0] === 'test') {
    const testArgs = args.slice(1);
    const hasMode = testArgs.some(a => a === 'run' || a === '--watch' || a === '-w');
    process.exit(runToolCommand('vitest', hasMode ? testArgs : ['run', ...testArgs]));
  }

  if (args.includes('--version') || args.includes('-v')) {
    console.log(`yaffa v${YAFFA_VERSION}`);
    return;
  }

  const dryRun = args.includes('--dry-run');
  const skipTests = args.includes('--skip-tests');
  const flat = args.includes('--flat');
  const watch = args.includes('--watch') || args.includes('-w');
  const silent = args.includes('--silent');
  const editorFlagIdx = args.indexOf('--editor');
  const editor = editorFlagIdx !== -1 ? args[editorFlagIdx + 1] : undefined;

  const knownFlags = new Set(['--dry-run', '--skip-tests', '--flat', '--watch', '-w', '--silent', '--help', '-h']);
  const positional = args.filter(
    (a, idx) => !knownFlags.has(a) && a !== '--editor' && (editorFlagIdx === -1 || idx !== editorFlagIdx + 1)
  );
  const [command, arg1, arg2] = positional;

  if (!command || args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  if (command === 'new' || command === 'create') {
    runNew(arg1, dryRun);
  } else if (command === 'generate' || command === 'g') {
    runGenerate(arg1, arg2, { dryRun, skipTests, flat });
  } else if (command === 'check') {
    if (watch) {
      runCheckWatch();
    } else {
      const ok = runCheck();
      if (!ok) process.exit(1);
    }
  } else if (command === 'doctor' || command === 'info') {
    const ok = runDoctor();
    if (!ok) process.exit(1);
  } else if (command === 'routes') {
    runRoutes();
  } else if (command === 'api:sync') {
    runApiSync(arg1)
      .then(ok => {
        if (!ok) process.exit(1);
      })
      .catch(err => {
        console.error('[yaffa api:sync]', err);
        process.exit(1);
      });
  } else if (command === 'setup-ide') {
    const ok = runSetupIde({ silent, editor });
    if (!ok) process.exit(1);
  } else if (command === 'docs') {
    const ok = runDocs(arg1, 'docs');
    if (!ok) process.exit(1);
  } else if (command === 'llms') {
    const ok = runDocs(undefined, 'llms');
    if (!ok) process.exit(1);
  } else {
    printHelp();
    process.exit(1);
  }
}

function printHelp() {
  console.log(`
${colors.bold(colors.cyan(`Yaffa CLI v${YAFFA_VERSION}`))}

Commands:
  ${colors.cyan('yaffa new <app-name>')}            Create a new Yaffa application
  ${colors.cyan('yaffa dev')}                       Start the Vite dev server
  ${colors.cyan('yaffa build')}                     Build the app for production
  ${colors.cyan('yaffa test')}                      Run Vitest test suite
  ${colors.cyan('yaffa check [--watch]')}           Validate and typecheck all component templates
  ${colors.cyan('yaffa doctor')}                    Check project tsconfig, Vite config, and environment
  ${colors.cyan('yaffa routes')}                    Print resolved routes from *.module.ts files
  ${colors.cyan('yaffa api:sync <file-or-url>')}    Generate src/yaffa-api.d.ts from an OpenAPI 3.x spec
  ${colors.cyan('yaffa docs [topic|list]')}         Print bundled Yaffa agent/developer reference (AGENTS.md)
  ${colors.cyan('yaffa llms')}                      Print concise LLM index (llms.txt)
  ${colors.cyan('yaffa setup-ide')}                 Install the Yaffa VS Code extension for template IntelliSense
  ${colors.cyan('yaffa g component <path/name>')}   Generate & auto-register a component (+ spec)
  ${colors.cyan('yaffa g service <path/name>')}     Generate & auto-register a service
  ${colors.cyan('yaffa g module <path/name>')}      Generate a feature module
  ${colors.cyan('yaffa g store <path/name>')}       Generate & auto-register a Redux store
  ${colors.cyan('yaffa g pipe <path/name>')}        Generate a custom @Pipe()
  ${colors.cyan('yaffa g guard <path/name>')}       Generate a route guard
  ${colors.cyan('yaffa g resolver <path/name>')}    Generate a route data resolver
  ${colors.cyan('yaffa g interceptor <path/name>')} Generate an HTTP request interceptor
  ${colors.cyan('yaffa g token <path/name>')}       Generate a DI InjectionToken

Flags:
  ${colors.cyan('--dry-run')}                     Preview files without writing to disk
  ${colors.cyan('--skip-tests')}                  Skip generating .spec.ts for components
  ${colors.cyan('--flat')}                        Generate component files without a subfolder
  ${colors.cyan('--watch, -w')}                   Watch for changes (check/test)
  ${colors.cyan('--editor <cmd>')}                Target a specific editor CLI for setup-ide
  ${colors.cyan('--silent')}                      Suppress setup-ide status output
  ${colors.cyan('--version, -v')}                 Show CLI version
  ${colors.cyan('--help, -h')}                    Show this help message
`);
}

const isDirectRun = (() => {
  if (typeof process === 'undefined' || !process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();

if (isDirectRun) {
  runCli();
}
