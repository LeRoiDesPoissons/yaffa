import fs from 'node:fs';
import path from 'node:path';
import ts from '@typescript/typescript6';

export interface IndexedMember {
  name: string;
  typeText: string;
  jsdoc: string;
  start: number;
}

export interface IndexedComponent {
  selector: string;
  className: string;
  tsPath: string;
  htmlPath?: string;
  jsdoc: string;
  classStart: number;
  props: IndexedMember[];
  emits: IndexedMember[];
  models: IndexedMember[];
}

export interface IndexedPipe {
  name: string;
  description: string;
  tsPath?: string;
  start?: number;
}

export interface IndexedRoute {
  pattern: string;
  target: string;
  sourceModule: string;
  isWildcard: boolean;
}

export interface WorkspaceIndex {
  components: Map<string, IndexedComponent>; // selector -> component
  htmlToComponent: Map<string, IndexedComponent>; // normalized htmlPath -> component
  declaredComponents: Set<string>;
  pipes: IndexedPipe[];
  routes: IndexedRoute[];
}

const BUILTIN_PIPES: IndexedPipe[] = [
  {
    name: 'uppercase',
    description: 'Built-in pipe: converts a string value to uppercase.\n\n**Example**\n```html\n{{ title | uppercase }}\n```'
  },
  {
    name: 'lowercase',
    description: 'Built-in pipe: converts a string value to lowercase.\n\n**Example**\n```html\n{{ email | lowercase }}\n```'
  },
  {
    name: 'json',
    description: 'Built-in pipe: formats any value as pretty-printed JSON (safe on circular refs).\n\n**Example**\n```html\n<pre>{{ state | json }}</pre>\n```'
  },
  {
    name: 'currency',
    description: 'Built-in pipe: formats a number using memoized `Intl.NumberFormat`.\n\n**Example**\n```html\n{{ price | currency:\'EUR\':\'de-DE\' }}\n```'
  },
  {
    name: 'date',
    description: 'Built-in pipe: formats a `Date`, ISO string, or epoch number using `toLocaleDateString`.\n\n**Example**\n```html\n{{ createdAt | date:\'en-US\' }}\n```'
  },
  {
    name: 'number',
    description: 'Built-in i18n pipe: formats a number using `Intl.NumberFormat` and the active locale.\n\n**Example**\n```html\n{{ total | number:\'en-US\':2:2 }}\n```'
  },
  {
    name: 'translate',
    description: 'Built-in i18n pipe: translates a message key using `registerTranslations()` and the reactive `currentLocale`.\n\n**Example**\n```html\n{{ \'app.title\' | translate }}\n```'
  }
];

function normalizePath(p: string): string {
  const resolved = path.resolve(p).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getJsDocText(node: ts.Node, sourceFile: ts.SourceFile): string {
  const tags = ts.getJSDocCommentsAndTags(node);
  const parts: string[] = [];
  for (const tag of tags) {
    if (ts.isJSDoc(tag)) {
      if (typeof tag.comment === 'string') {
        parts.push(tag.comment);
      } else if (Array.isArray(tag.comment)) {
        parts.push(tag.comment.map(c => c.text).join(''));
      }
      if (tag.tags) {
        for (const t of tag.tags) {
          const text = typeof t.comment === 'string' ? t.comment : '';
          parts.push(`@${t.tagName.text}${text ? ` ${text}` : ''}`);
        }
      }
    }
  }
  void sourceFile;
  return parts.join('\n\n').trim();
}

function getDecoratorCall(node: ts.HasDecorators, name: string): ts.CallExpression | undefined {
  const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
  if (!decorators) return undefined;
  for (const d of decorators) {
    if (
      ts.isCallExpression(d.expression) &&
      ts.isIdentifier(d.expression.expression) &&
      d.expression.expression.text === name
    ) {
      return d.expression;
    }
  }
  return undefined;
}

function getStringLiteral(node: ts.Node | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function getObjProp(obj: ts.ObjectLiteralExpression, propName: string): ts.Expression | undefined {
  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ((ts.isIdentifier(prop.name) && prop.name.text === propName) ||
        (ts.isStringLiteral(prop.name) && prop.name.text === propName))
    ) {
      return prop.initializer;
    }
  }
  return undefined;
}

function joinPaths(base: string, seg: string): string {
  if (seg === '*') return '*';
  if (!seg || seg === '/') return base || '/';
  const cleanBase = base === '/' ? '' : base.replace(/\/$/, '');
  const cleanSeg = seg.startsWith('/') ? seg : `/${seg}`;
  return `${cleanBase}${cleanSeg}`;
}

export function scanWorkspaceIndex(srcRoot: string): WorkspaceIndex {
  const components = new Map<string, IndexedComponent>();
  const htmlToComponent = new Map<string, IndexedComponent>();
  const declaredComponents = new Set<string>();
  const pipes: IndexedPipe[] = [...BUILTIN_PIPES];
  const routes: IndexedRoute[] = [];

  if (!fs.existsSync(srcRoot)) {
    return { components, htmlToComponent, declaredComponents, pipes, routes };
  }

  const tsFiles: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walk(full);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.endsWith('.spec.ts')
      ) {
        tsFiles.push(full);
      }
    }
  }
  walk(srcRoot);

  const parsedFiles: Array<{ file: string; sf: ts.SourceFile }> = [];
  const modulePrefixes = new Map<string, string>();

  for (const file of tsFiles) {
    const text = fs.readFileSync(file, 'utf-8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
    parsedFiles.push({ file, sf });

    function visitForPrefixes(node: ts.Node) {
      if (ts.isCallExpression(node)) {
        if (
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isIdentifier(node.expression.expression) &&
          node.expression.name.text === 'forChild'
        ) {
          const prefix = getStringLiteral(node.arguments[0]);
          if (prefix !== null) modulePrefixes.set(node.expression.expression.text, prefix);
        }
        if (ts.isIdentifier(node.expression) && node.expression.text === 'createFeatureModule') {
          const mod = node.arguments[0];
          const prefix = getStringLiteral(node.arguments[1]);
          if (mod && ts.isIdentifier(mod) && prefix !== null) {
            modulePrefixes.set(mod.text, prefix);
          }
        }
      }
      ts.forEachChild(node, visitForPrefixes);
    }
    visitForPrefixes(sf);
  }

  for (const { file, sf } of parsedFiles) {
    const localArrays = new Map<string, ts.ArrayLiteralExpression>();
    for (const stmt of sf.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            const init =
              ts.isAsExpression(decl.initializer) || ts.isSatisfiesExpression(decl.initializer)
                ? decl.initializer.expression
                : decl.initializer;
            if (ts.isArrayLiteralExpression(init)) {
              localArrays.set(decl.name.text, init);
            }
          }
        }
      }
    }

    for (const stmt of sf.statements) {
      if (!ts.isClassDeclaration(stmt) || !stmt.name) continue;
      const className = stmt.name.text;

      // @Component
      const compCall = getDecoratorCall(stmt, 'Component');
      if (compCall && compCall.arguments[0] && ts.isObjectLiteralExpression(compCall.arguments[0])) {
        const obj = compCall.arguments[0];
        const selector = getStringLiteral(getObjProp(obj, 'selector'));
        const templateUrl = getStringLiteral(getObjProp(obj, 'templateUrl'));
        if (selector) {
          const htmlPath = templateUrl ? path.resolve(path.dirname(file), templateUrl) : undefined;
          const props: IndexedMember[] = [];
          const emits: IndexedMember[] = [];
          const models: IndexedMember[] = [];

          for (const member of stmt.members) {
            if (!ts.isPropertyDeclaration(member) || !member.name) continue;
            const memberName = member.name.getText(sf);
            const typeText = member.type
              ? member.type.getText(sf)
              : member.initializer
              ? member.initializer.getText(sf)
              : 'unknown';
            const jsdoc = getJsDocText(member, sf);

            if (getDecoratorCall(member, 'Prop')) {
              props.push({ name: memberName, typeText, jsdoc, start: member.name.getStart(sf) });
            }
            if (getDecoratorCall(member, 'Emit')) {
              emits.push({ name: memberName, typeText, jsdoc, start: member.name.getStart(sf) });
            }
            if (getDecoratorCall(member, 'Model')) {
              models.push({ name: memberName, typeText, jsdoc, start: member.name.getStart(sf) });
            }
          }

          const indexed: IndexedComponent = {
            selector,
            className,
            tsPath: file,
            htmlPath,
            jsdoc: getJsDocText(stmt, sf),
            classStart: stmt.name.getStart(sf),
            props,
            emits,
            models
          };
          components.set(selector, indexed);
          if (htmlPath) {
            htmlToComponent.set(normalizePath(htmlPath), indexed);
          }
        }
      }

      // @Pipe
      const pipeCall = getDecoratorCall(stmt, 'Pipe');
      if (pipeCall && pipeCall.arguments[0] && ts.isObjectLiteralExpression(pipeCall.arguments[0])) {
        const pipeName = getStringLiteral(getObjProp(pipeCall.arguments[0], 'name'));
        if (pipeName) {
          pipes.push({
            name: pipeName,
            description: getJsDocText(stmt, sf) || `Custom pipe (${className})`,
            tsPath: file,
            start: stmt.name.getStart(sf)
          });
        }
      }

      // @Module
      const modCall = getDecoratorCall(stmt, 'Module');
      if (modCall && modCall.arguments[0] && ts.isObjectLiteralExpression(modCall.arguments[0])) {
        const obj = modCall.arguments[0];
        const decls = getObjProp(obj, 'declarations');
        if (decls && ts.isArrayLiteralExpression(decls)) {
          for (const el of decls.elements) {
            if (ts.isIdentifier(el)) declaredComponents.add(el.text);
          }
        }

        const routesProp = getObjProp(obj, 'routes');
        const routesArr =
          routesProp && ts.isArrayLiteralExpression(routesProp)
            ? routesProp
            : routesProp && ts.isIdentifier(routesProp)
            ? localArrays.get(routesProp.text)
            : undefined;

        if (routesArr) {
          const prefix = modulePrefixes.get(className) ?? '';
          collectRoutes(routesArr, prefix, className, routes);
        }
      }
    }
  }

  return { components, htmlToComponent, declaredComponents, pipes, routes };
}

function collectRoutes(
  arr: ts.ArrayLiteralExpression,
  parentPath: string,
  sourceModule: string,
  out: IndexedRoute[]
) {
  for (const el of arr.elements) {
    if (!ts.isObjectLiteralExpression(el)) continue;
    const rawPath = getStringLiteral(getObjProp(el, 'path'));
    if (rawPath === null) continue;
    const full = rawPath === '*' ? '*' : joinPaths(parentPath, rawPath);
    const comp = getObjProp(el, 'component');
    const redir = getStringLiteral(getObjProp(el, 'redirectTo'));
    const children = getObjProp(el, 'children');
    const loadComp = getObjProp(el, 'loadComponent');
    const loadMod = getObjProp(el, 'loadModule');
    const hasChildren = Boolean(children && ts.isArrayLiteralExpression(children) && children.elements.length > 0);
    const target = comp
      ? comp.getText()
      : redir !== null
      ? `-> ${redir}`
      : loadComp
      ? '(lazy component)'
      : loadMod
      ? '(lazy module)'
      : '(route)';

    if (!hasChildren || comp || redir !== null || loadComp || loadMod) {
      out.push({ pattern: full, target, sourceModule, isWildcard: rawPath === '*' });
    }
    if (children && ts.isArrayLiteralExpression(children)) {
      collectRoutes(children, full === '*' ? parentPath : full, sourceModule, out);
    }
  }
}

export function findComponentForHtml(index: WorkspaceIndex, htmlPath: string): IndexedComponent | undefined {
  return index.htmlToComponent.get(normalizePath(htmlPath));
}

export function matchesRoute(rawPath: string, routes: IndexedRoute[]): boolean {
  const concrete = routes.filter(r => !r.isWildcard);
  if (concrete.length === 0) return true;
  const pathname = rawPath.split('?')[0].split('#')[0] || '/';
  for (const r of concrete) {
    const escaped = r.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexStr = escaped.replace(/:([a-zA-Z0-9_]+)/g, '([^/]+)');
    const normalized = regexStr === '/' ? '/' : regexStr.replace(/\/$/, '');
    if (new RegExp(`^${normalized}/?$`).test(pathname)) return true;
  }
  return false;
}
