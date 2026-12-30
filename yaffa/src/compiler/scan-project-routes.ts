import fs from 'node:fs';
import path from 'node:path';
import * as parser from '@babel/parser';
import traverseModule, { NodePath } from '@babel/traverse';
import * as t from '@babel/types';

type TraverseFn = typeof traverseModule;
const traverse: TraverseFn =
  (traverseModule as unknown as { default?: TraverseFn }).default ?? traverseModule;

export interface ScannedRoute {
  pattern: string;
  target: string;
  sourceModule: string;
  isWildcard: boolean;
}

function extractString(node: t.Node | null | undefined): string | null {
  if (!node) return null;
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0].value.cooked ?? node.quasis[0].value.raw;
  }
  return null;
}

export function joinRoutePaths(base: string, seg: string): string {
  if (seg === '*') return '*';
  if (!seg || seg === '/') return base || '/';
  const cleanBase = base === '/' ? '' : base.replace(/\/$/, '');
  const cleanSeg = seg.startsWith('/') ? seg : `/${seg}`;
  return `${cleanBase}${cleanSeg}`;
}

function getObjectProp(obj: t.ObjectExpression, name: string): t.Expression | null {
  for (const prop of obj.properties) {
    if (
      t.isObjectProperty(prop) &&
      ((t.isIdentifier(prop.key) && prop.key.name === name) ||
        (t.isStringLiteral(prop.key) && prop.key.value === name))
    ) {
      return t.isExpression(prop.value) ? prop.value : null;
    }
  }
  return null;
}

function collectRoutesFromArray(
  arr: t.ArrayExpression,
  parentPath: string,
  sourceModule: string,
  out: ScannedRoute[]
) {
  for (const elem of arr.elements) {
    if (!elem || !t.isObjectExpression(elem)) continue;
    const rawPath = extractString(getObjectProp(elem, 'path'));
    if (rawPath === null) continue;

    const fullPattern = rawPath === '*' ? '*' : joinRoutePaths(parentPath, rawPath);
    const compNode = getObjectProp(elem, 'component');
    const redirVal = extractString(getObjectProp(elem, 'redirectTo'));
    const lazyComp = getObjectProp(elem, 'loadComponent');
    const lazyMod = getObjectProp(elem, 'loadModule');
    const childrenNode = getObjectProp(elem, 'children');

    const target = compNode
      ? t.isIdentifier(compNode)
        ? compNode.name
        : extractString(compNode) ?? '(component)'
      : redirVal !== null
      ? `-> ${redirVal}`
      : lazyComp || lazyMod
      ? '(lazy)'
      : '(wrapper)';

    const hasChildren = Boolean(childrenNode && t.isArrayExpression(childrenNode) && childrenNode.elements.length > 0);

    if (!hasChildren || compNode || redirVal !== null || lazyComp || lazyMod) {
      out.push({
        pattern: fullPattern,
        target,
        sourceModule,
        isWildcard: rawPath === '*'
      });
    }

    if (childrenNode && t.isArrayExpression(childrenNode)) {
      collectRoutesFromArray(childrenNode, fullPattern === '*' ? parentPath : fullPattern, sourceModule, out);
    }
  }
}

/**
 * Scans `srcRoot` using Babel AST to collect all `@Module({ routes })` and `forChild('/prefix')` routes.
 */
export function scanProjectRoutes(srcRoot: string): ScannedRoute[] {
  if (!fs.existsSync(srcRoot)) return [];

  const tsFiles: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walk(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.endsWith('.spec.ts')
      ) {
        tsFiles.push(fullPath);
      }
    }
  }
  walk(srcRoot);

  const parsedFiles: Array<{ file: string; ast: t.File }> = [];
  const modulePrefixes = new Map<string, string>();
  const filePrefixes = new Map<string, string>();

  function resolveImportSpecifier(fromFile: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) return null;
    const base = path.resolve(path.dirname(fromFile), specifier);
    const candidates = [base, `${base}.ts`, path.join(base, 'index.ts')];
    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) {
        return path.resolve(c);
      }
    }
    return path.resolve(base.endsWith('.ts') ? base : `${base}.ts`);
  }

  function findDynamicImportSpecifier(node: t.Node | null | undefined): string | null {
    if (!node) return null;
    let found: string | null = null;
    if (node.type === 'ImportExpression') {
      return extractString((node as unknown as { source?: t.Node }).source);
    }
    if (t.isCallExpression(node) && t.isImport(node.callee)) {
      return extractString(node.arguments[0]);
    }
    if (t.isArrowFunctionExpression(node) || t.isFunctionExpression(node)) {
      if (t.isExpression(node.body)) {
        return findDynamicImportSpecifier(node.body);
      }
      for (const stmt of node.body.body) {
        if (t.isReturnStatement(stmt) && stmt.argument) {
          found = findDynamicImportSpecifier(stmt.argument);
          if (found) return found;
        }
      }
    }
    if (t.isCallExpression(node) && t.isMemberExpression(node.callee)) {
      return findDynamicImportSpecifier(node.callee.object);
    }
    return found;
  }

  for (const file of tsFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    if (!content.includes('@Module') && !content.includes('forChild') && !content.includes('createFeatureModule')) {
      continue;
    }
    try {
      const ast = parser.parse(content, {
        sourceType: 'module',
        plugins: ['typescript', 'decorators-legacy']
      });
      parsedFiles.push({ file, ast });

      traverse(ast, {
        CallExpression(callPath: NodePath<t.CallExpression>) {
          const callee = callPath.node.callee;
          // Match `TasksModule.forChild('/tasks')`
          if (
            t.isMemberExpression(callee) &&
            t.isIdentifier(callee.object) &&
            t.isIdentifier(callee.property, { name: 'forChild' })
          ) {
            const prefix = extractString(callPath.node.arguments[0]);
            if (prefix !== null) {
              modulePrefixes.set(callee.object.name, prefix);
            }
          }
          // Match `createFeatureModule(TasksModule, '/tasks')`
          if (t.isIdentifier(callee, { name: 'createFeatureModule' })) {
            const modArg = callPath.node.arguments[0];
            const prefix = extractString(callPath.node.arguments[1]);
            if (t.isIdentifier(modArg) && prefix !== null) {
              modulePrefixes.set(modArg.name, prefix);
            }
          }
        },
        ObjectExpression(objPath: NodePath<t.ObjectExpression>) {
          const lazyMod = getObjectProp(objPath.node, 'loadModule');
          if (!lazyMod) return;
          const rawPath = extractString(getObjectProp(objPath.node, 'path'));
          const spec = findDynamicImportSpecifier(lazyMod);
          if (rawPath !== null && spec) {
            const resolved = resolveImportSpecifier(file, spec);
            if (resolved) {
              filePrefixes.set(resolved, rawPath);
            }
          }
        }
      });
    } catch {
      // Ignore files with syntax errors during scanning
    }
  }

  const routes: ScannedRoute[] = [];

  for (const { file, ast } of parsedFiles) {
    // Collect top-level const route arrays so `@Module({ routes })` referencing a local variable works too
    const localArrays = new Map<string, t.ArrayExpression>();
    for (const stmt of ast.program.body) {
      const decl = t.isExportNamedDeclaration(stmt) ? stmt.declaration : stmt;
      if (t.isVariableDeclaration(decl)) {
        for (const d of decl.declarations) {
          if (t.isIdentifier(d.id)) {
            const init = t.isTSAsExpression(d.init) || t.isTSSatisfiesExpression(d.init)
              ? d.init.expression
              : d.init;
            if (t.isArrayExpression(init)) {
              localArrays.set(d.id.name, init);
            }
          }
        }
      }
    }

    traverse(ast, {
      ClassDeclaration(classPath: NodePath<t.ClassDeclaration>) {
        const decorators = classPath.node.decorators;
        if (!decorators) return;
        const modDec = decorators.find(
          d => t.isCallExpression(d.expression) && t.isIdentifier(d.expression.callee, { name: 'Module' })
        );
        if (!modDec || !t.isCallExpression(modDec.expression)) return;

        const arg = modDec.expression.arguments[0];
        if (!t.isObjectExpression(arg)) return;

        const modName = classPath.node.id?.name ?? 'AnonymousModule';
        const prefix = modulePrefixes.get(modName) ?? filePrefixes.get(path.resolve(file)) ?? '';
        const routesProp = getObjectProp(arg, 'routes');
        if (!routesProp) return;

        let routesArr: t.ArrayExpression | null = null;
        if (t.isArrayExpression(routesProp)) {
          routesArr = routesProp;
        } else if (t.isIdentifier(routesProp)) {
          routesArr = localArrays.get(routesProp.name) ?? null;
        }

        if (routesArr) {
          collectRoutesFromArray(routesArr, prefix, modName, routes);
        }
      }
    });
  }

  return routes;
}

/**
 * Converts a route pattern like `'/tasks/:id'` into a TypeScript type literal (`` `/tasks/${string}` ``).
 */
export function routePatternToTsType(pattern: string): string {
  const normalized = pattern.length > 1 ? pattern.replace(/\/$/, '') : pattern;
  if (!/:([a-zA-Z0-9_]+)/.test(normalized)) {
    return JSON.stringify(normalized);
  }
  const tpl = normalized.replace(/:([a-zA-Z0-9_]+)/g, '${string}');
  return `\`${tpl}\``;
}

/**
 * Builds the deduplicated TypeScript union type for all concrete (non-wildcard) routes.
 */
export function buildRouteUnionType(routes: ScannedRoute[]): string | null {
  const types = Array.from(
    new Set(
      routes
        .filter(r => !r.isWildcard)
        .map(r => routePatternToTsType(r.pattern))
    )
  );
  if (types.length === 0) return null;
  return types.join(' | ');
}

/**
 * Tests whether a static path (e.g. `'/tasks/42?tab=info'`) matches any concrete registered route.
 */
export function matchesRegisteredRoute(rawPath: string, routes: ScannedRoute[]): boolean {
  const concrete = routes.filter(r => !r.isWildcard);
  if (concrete.length === 0) return true;

  const pathname = rawPath.split('?')[0].split('#')[0] || '/';
  for (const route of concrete) {
    const escaped = route.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexStr = escaped.replace(/:([a-zA-Z0-9_]+)/g, '([^/]+)');
    const normalized = regexStr === '/' ? '/' : regexStr.replace(/\/$/, '');
    if (new RegExp(`^${normalized}/?$`).test(pathname)) {
      return true;
    }
  }
  return false;
}

/**
 * Writes `src/yaffa-routes.d.ts` augmenting `YaffaRouteRegistry` when concrete routes exist.
 * Only writes to disk if file contents changed.
 */
export function syncRouteTypesFile(srcRoot: string, routes: ScannedRoute[]): string | null {
  if (!fs.existsSync(srcRoot)) return null;
  const unionLines = Array.from(
    new Set(
      routes
        .filter(r => !r.isWildcard)
        .map(r => routePatternToTsType(r.pattern))
    )
  );
  if (unionLines.length === 0) return null;

  const outPath = path.join(srcRoot, 'yaffa-routes.d.ts');
  const content = [
    '// Auto-generated by Yaffa — do not edit manually.',
    '// Regenerated automatically by YaffaPlugin(), `yaffa check`, and `yaffa routes`.',
    'export {};',
    '',
    'declare global {',
    '  interface YaffaRouteRegistry {',
    '    routes:',
    ...unionLines.map((t, idx) => `      | ${t}${idx === unionLines.length - 1 ? ';' : ''}`),
    '  }',
    '}',
    ''
  ].join('\n');

  if (fs.existsSync(outPath) && fs.readFileSync(outPath, 'utf-8') === content) {
    return outPath;
  }
  fs.writeFileSync(outPath, content, 'utf-8');
  return outPath;
}
