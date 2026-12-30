import fs from 'node:fs';
import path from 'node:path';
import {
  invalidateTypecheckCache,
  loadProjectDeclarationFiles,
  scanProjectRegistry,
  syncRouteTypesFile,
  transformComponentClass,
  typeCheckSourceFile,
  typeCheckTemplate,
  validateTemplateTags
} from '../compiler';

/**
 * Scans `src/` for all `@Component()` classes, validating custom element tags and typechecking their templates.
 *
 * @returns `true` if all templates pass without errors.
 */
export function runCheck(rootDir = process.cwd()): boolean {
  const srcRoot = path.resolve(rootDir, 'src');
  if (!fs.existsSync(srcRoot)) {
    console.error(`[yaffa check] No src/ directory found at ${srcRoot}`);
    return false;
  }

  const registry = scanProjectRegistry(srcRoot);
  syncRouteTypesFile(srcRoot, registry.routes);
  const allErrors: string[] = [];
  const dtsFiles: string[] = [];
  const tsFiles: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
        dtsFiles.push(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.spec.ts') &&
        !entry.name.endsWith('.test.ts')
      ) {
        tsFiles.push(fullPath);
      }
    }
  }

  walk(srcRoot);
  loadProjectDeclarationFiles(dtsFiles);

  for (const fullPath of tsFiles) {
    const code = fs.readFileSync(fullPath, 'utf-8');
    let transformed;
    try {
      transformed = transformComponentClass(code, fullPath);
    } catch (err) {
      allErrors.push(`[Parse Error] ${fullPath}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (!transformed.isComponent || !transformed.meta.templateUrl) {
      allErrors.push(...typeCheckSourceFile(fullPath, code));
      continue;
    }

    const htmlPath = path.resolve(path.dirname(fullPath), transformed.meta.templateUrl);
    if (!fs.existsSync(htmlPath)) {
      allErrors.push(`[Missing Template] ${htmlPath} referenced by ${fullPath}`);
      continue;
    }

    const htmlContent = fs.readFileSync(htmlPath, 'utf-8');
    allErrors.push(...validateTemplateTags(htmlPath, htmlContent, registry));
    allErrors.push(...typeCheckTemplate(fullPath, code, transformed.className, htmlContent, registry.routes, htmlPath));
  }

  if (allErrors.length > 0) {
    allErrors.forEach(err => console.error(err));
    return false;
  }

  console.log('[yaffa check] All templates and TypeScript files passed validation and typechecking.');
  return true;
}

/**
 * Watches `src/` for `.ts` and `.html` changes and re-runs {@link runCheck}.
 */
export function runCheckWatch(rootDir = process.cwd()): void {
  const srcRoot = path.resolve(rootDir, 'src');
  if (!fs.existsSync(srcRoot)) {
    console.error(`[yaffa check] No src/ directory found at ${srcRoot}`);
    process.exit(1);
  }
  runCheck(rootDir);
  console.log(`[yaffa check] Watching ${srcRoot} for changes...`);

  let timer: ReturnType<typeof setTimeout> | null = null;
  const pendingFiles = new Set<string>();
  fs.watch(srcRoot, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    if (filename.endsWith('yaffa-routes.d.ts')) return;
    if (!filename.endsWith('.ts') && !filename.endsWith('.html')) return;
    pendingFiles.add(filename);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const changed = Array.from(pendingFiles);
      pendingFiles.clear();
      for (const f of changed) {
        if (f.endsWith('.ts')) {
          invalidateTypecheckCache(path.resolve(srcRoot, f));
        }
      }
      console.log(`\n[yaffa check] Change detected in ${changed.join(', ')}, re-checking...`);
      runCheck(rootDir);
    }, 150);
  });
}
