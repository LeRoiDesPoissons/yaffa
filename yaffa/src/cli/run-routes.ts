import fs from 'node:fs';
import path from 'node:path';
import { scanProjectRoutes, syncRouteTypesFile } from '../compiler';

const colors = {
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`
};

/**
 * Scans `src/` for `@Module({ routes })` and `forChild('/prefix')` declarations,
 * prints the resolved route table, and regenerates `src/yaffa-routes.d.ts` for typesafe routing.
 */
export function runRoutes(rootDir = process.cwd()): void {
  const srcRoot = path.resolve(rootDir, 'src');
  if (!fs.existsSync(srcRoot)) {
    console.error(`[yaffa routes] No src/ directory found at ${srcRoot}`);
    return;
  }

  const routes = scanProjectRoutes(srcRoot);
  const generated = syncRouteTypesFile(srcRoot, routes);

  console.log(`\n${colors.bold(colors.cyan('Yaffa Routes'))}\n`);
  if (routes.length === 0) {
    console.log('  No routes found in *.module.ts files.\n');
    return;
  }

  const maxPath = Math.max(...routes.map(r => r.pattern.length), 4);
  const maxTarget = Math.max(...routes.map(r => r.target.length), 6);
  for (const r of routes) {
    console.log(
      `  ${colors.cyan(r.pattern.padEnd(maxPath + 2))} ${r.target.padEnd(maxTarget + 2)} ${colors.yellow(`(${r.sourceModule})`)}`
    );
  }
  if (generated) {
    console.log(`\n  ${colors.green('SYNCED')} ${path.relative(rootDir, generated)}`);
  }
  console.log('');
}
