import fs from 'node:fs';
import path from 'node:path';
import ts from '@typescript/typescript6';

const colors = {
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`
};

/**
 * Inspects the current Yaffa project configuration (`tsconfig.json`, `vite.config.*`, `src/`)
 * and prints environment info and actionable diagnostics.
 *
 * @returns `true` if no critical configuration errors were found.
 */
export function runDoctor(rootDir = process.cwd()): boolean {
  console.log(`\n${colors.bold(colors.cyan('Yaffa Doctor'))}\n`);
  console.log(`  Node.js: ${process.version}`);
  console.log(`  Project: ${rootDir}\n`);

  let ok = true;

  const srcDir = path.resolve(rootDir, 'src');
  if (fs.existsSync(srcDir)) {
    console.log(`  ${colors.green('OK')}   src/ directory found`);
  } else {
    console.log(`  ${colors.red('FAIL')} src/ directory not found`);
    ok = false;
  }

  const tsconfigPath = path.resolve(rootDir, 'tsconfig.json');
  if (fs.existsSync(tsconfigPath)) {
    try {
      const raw = fs.readFileSync(tsconfigPath, 'utf-8');
      const parsed = ts.parseConfigFileTextToJson(tsconfigPath, raw);
      if (parsed.error) {
        throw new Error('parse error');
      }
      const tsconfig = parsed.config as { compilerOptions?: Record<string, unknown> };
      const opts = tsconfig.compilerOptions || {};

      if (opts.experimentalDecorators === true) {
        console.log(`  ${colors.green('OK')}   tsconfig.json: experimentalDecorators is enabled`);
      } else {
        console.log(`  ${colors.red('FAIL')} tsconfig.json: set "experimentalDecorators": true`);
        ok = false;
      }

      if (opts.useDefineForClassFields === false) {
        console.log(`  ${colors.green('OK')}   tsconfig.json: useDefineForClassFields is false`);
      } else {
        console.log(
          `  ${colors.red('FAIL')} tsconfig.json: set "useDefineForClassFields": false so @Prop()/@Emit() work cleanly`
        );
        ok = false;
      }
    } catch {
      console.log(`  ${colors.yellow('WARN')} tsconfig.json could not be parsed as JSON`);
    }
  } else {
    console.log(`  ${colors.red('FAIL')} tsconfig.json not found`);
    ok = false;
  }

  const viteCandidates = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs'];
  const viteConfigName = viteCandidates.find(c => fs.existsSync(path.resolve(rootDir, c)));
  if (viteConfigName) {
    const content = fs.readFileSync(path.resolve(rootDir, viteConfigName), 'utf-8');
    if (content.includes('YaffaPlugin')) {
      console.log(`  ${colors.green('OK')}   ${viteConfigName}: YaffaPlugin() configured`);
    } else {
      console.log(`  ${colors.red('FAIL')} ${viteConfigName}: missing YaffaPlugin()`);
      ok = false;
    }

    if (/exclude\s*:\s*\[[\s\S]*?['"](?:@leroidespoissons\/)?yaffa['"]/.test(content)) {
      console.log(`  ${colors.green('OK')}   ${viteConfigName}: optimizeDeps.exclude includes '@leroidespoissons/yaffa'`);
    } else {
      console.log(
        `  ${colors.yellow('WARN')} ${viteConfigName}: add optimizeDeps: { exclude: ['@leroidespoissons/yaffa'] } to avoid duplicate singletons`
      );
    }
  } else {
    console.log(`  ${colors.red('FAIL')} vite.config.ts not found`);
    ok = false;
  }

  const pkgPath = path.resolve(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (allDeps.sass) {
        console.log(`  ${colors.green('OK')}   package.json: sass is configured for .scss component styles`);
      } else {
        console.log(
          `  ${colors.yellow('WARN')} package.json: "sass" is not listed in devDependencies (required for .scss styleUrl files)`
        );
      }
    } catch {
      // ignore invalid package.json
    }
  }

  console.log('');
  return ok;
}
