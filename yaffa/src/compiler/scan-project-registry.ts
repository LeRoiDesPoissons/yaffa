import fs from 'node:fs';
import path from 'node:path';
import { scanProjectRoutes } from './scan-project-routes';
import { ProjectRegistry } from './types';

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

export function scanProjectRegistry(srcRoot: string): ProjectRegistry {
  const selectorToComponent = new Map<string, string>();
  const declaredComponents = new Set<string>();

  function walkDir(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walkDir(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.endsWith('.spec.ts') &&
        !entry.name.endsWith('.test.ts')
      ) {
        const content = stripComments(fs.readFileSync(fullPath, 'utf-8'));

        const compRegex =
          /@Component\s*\(\s*\{[\s\S]*?selector\s*:\s*['"`]([^'"`]+)['"`][\s\S]*?\}\s*\)(?:\s*@\w+(?:\([^)]*\))?)*\s*(?:export\s+(?:default\s+)?)?class\s+(\w+)/g;
        let compMatch: RegExpExecArray | null;
        while ((compMatch = compRegex.exec(content)) !== null) {
          selectorToComponent.set(compMatch[1], compMatch[2]);
        }

        const modRegex = /@Module\s*\(\s*\{([\s\S]*?)\}\s*\)(?:\s*@\w+(?:\([^)]*\))?)*\s*(?:export\s+(?:default\s+)?)?class\s+\w+/g;
        let modMatch: RegExpExecArray | null;
        while ((modMatch = modRegex.exec(content)) !== null) {
          const declMatch = modMatch[1].match(/declarations\s*:\s*\[([\s\S]*?)\]/);
          if (declMatch) {
            declMatch[1]
              .split(',')
              .map(s => s.trim())
              .filter(s => s && !s.startsWith('...'))
              .forEach(cls => declaredComponents.add(cls));
          }
        }
      }
    }
  }

  walkDir(srcRoot);
  const routes = scanProjectRoutes(srcRoot);
  return { selectorToComponent, declaredComponents, routes };
}
