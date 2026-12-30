import fs from 'node:fs';
import path from 'node:path';
import * as parser from '@babel/parser';
import generateModule from '@babel/generator';
import * as t from '@babel/types';
import { Project, ScriptTarget, ModuleResolutionKind } from 'ts-morph';
import { findInterpolationEnd, parseTemplateHTML } from './html-parser';
import { compileExpression, compileStatements } from './expression-compiler';
import { parseForExpression } from './template-compiler';
import { getForeignSyntaxHint } from './template-hints';
import { buildRouteUnionType, ScannedRoute } from './scan-project-routes';
import { ParsedNode } from './types';

type GenerateFn = typeof generateModule;
const generate: GenerateFn =
  (generateModule as unknown as { default?: GenerateFn }).default ?? generateModule;

let tsProject: Project | null = null;

function getTsProject(): Project {
  if (!tsProject) {
    const tsConfigPath = path.resolve(process.cwd(), 'tsconfig.json');
    const hasTsConfig = fs.existsSync(tsConfigPath);
    tsProject = new Project({
      ...(hasTsConfig ? { tsConfigFilePath: tsConfigPath, skipAddingFilesFromTsConfig: true } : { useInMemoryFileSystem: true }),
      compilerOptions: {
        target: ScriptTarget.ES2022,
        moduleResolution: ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        strict: true,
        experimentalDecorators: true
      }
    });
  }
  return tsProject;
}

/**
 * Refreshes a modified source file inside the cached `ts-morph` typecheck project
 * (used during Vite HMR and `yaffa check --watch`).
 */
export function invalidateTypecheckCache(filePath?: string): void {
  if (!tsProject) return;
  if (!filePath) {
    tsProject = null;
    return;
  }
  const existing = tsProject.getSourceFile(path.resolve(filePath));
  if (existing) {
    existing.refreshFromFileSystemSync();
  }
}

function escapeRawTemplateChunk(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

function preserveStringConcatLiterals(compiledExpr: string): string {
  try {
    const ast = parser.parse(`(${compiledExpr})`, {
      sourceType: 'module',
      plugins: ['typescript']
    });
    const stmt = ast.program.body[0];
    if (!t.isExpressionStatement(stmt) || !t.isBinaryExpression(stmt.expression, { operator: '+' })) {
      return compiledExpr;
    }

    const parts: t.Expression[] = [];
    let hasStringLiteral = false;
    function flatten(node: t.Expression) {
      if (t.isBinaryExpression(node, { operator: '+' }) && t.isExpression(node.left) && t.isExpression(node.right)) {
        flatten(node.left);
        flatten(node.right);
      } else {
        if (t.isStringLiteral(node)) hasStringLiteral = true;
        parts.push(node);
      }
    }
    flatten(stmt.expression);
    if (!hasStringLiteral) return compiledExpr;

    const quasis: t.TemplateElement[] = [];
    const expressions: t.Expression[] = [];
    let currentStr = '';

    for (const part of parts) {
      if (t.isStringLiteral(part)) {
        currentStr += part.value;
      } else {
        quasis.push(
          t.templateElement({ raw: escapeRawTemplateChunk(currentStr), cooked: currentStr }, false)
        );
        currentStr = '';
        expressions.push(part);
      }
    }
    quasis.push(
      t.templateElement({ raw: escapeRawTemplateChunk(currentStr), cooked: currentStr }, true)
    );
    const tpl = t.templateLiteral(quasis, expressions);
    return generate(tpl).code;
  } catch {
    return compiledExpr;
  }
}

function extractInterpolations(text: string): string[] {
  const results: string[] = [];
  let idx = 0;
  while (idx < text.length) {
    const open = text.indexOf('{{', idx);
    if (open === -1) break;
    const close = findInterpolationEnd(text, open);
    if (close === -1) break;
    results.push(text.slice(open + 2, close));
    idx = close + 2;
  }
  return results;
}

/**
 * Typechecks a component's HTML template expressions against its TypeScript class using `ts-morph`.
 * When `routes` are supplied, also validates `<router-link to>` and `<router-link [to]>` against registered routes.
 *
 * @returns An array of formatted diagnostic messages (empty when valid).
 */
export function typeCheckTemplate(
  tsFilePath: string,
  tsCode: string,
  className: string,
  htmlContent: string,
  routes?: ScannedRoute[],
  htmlFilePath?: string
): string[] {
  const checks: string[] = [];
  const hintErrors: string[] = [];
  const nodes = parseTemplateHTML(htmlContent);
  const routeUnion = routes ? buildRouteUnionType(routes) : null;

  function resolveExpr(expr: string, localNames: string[]): string {
    return compileExpression(expr, localNames);
  }

  function extractChildren(children: ParsedNode[], locals: string[]) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type === 'element' && child.attributes.has('*if')) {
        const compiledIf = resolveExpr(child.attributes.get('*if')!, locals);
        checks.push(`if (${compiledIf}) {`);
        extractElementBody(child, locals);
        let j = i + 1;
        let lastMatchedIdx = i;
        while (j < children.length) {
          const sib = children[j];
          if (sib.type === 'text' && !sib.text.trim()) {
            j++;
            continue;
          }
          if (sib.type === 'element' && sib.attributes.has('*else-if')) {
            checks.push(`} else if (${resolveExpr(sib.attributes.get('*else-if')!, locals)}) {`);
            extractElementBody(sib, locals);
            lastMatchedIdx = j;
            j++;
          } else if (sib.type === 'element' && sib.attributes.has('*else')) {
            checks.push(`} else {`);
            extractElementBody(sib, locals);
            lastMatchedIdx = j;
            j++;
            break;
          } else {
            break;
          }
        }
        checks.push(`}`);
        i = lastMatchedIdx;
        continue;
      }
      extract(child, locals);
    }
  }

  function extractElementBody(node: ParsedNode & { type: 'element' }, locals: string[]) {
    const nextLocals = [...locals];
    const forAttr = node.attributes.get('*for');
    let openedForBlock = false;

    if (forAttr) {
      try {
        const { itemVar, listExpr, indexVar, trackExprRaw } = parseForExpression(forAttr);
        const compiledList = resolveExpr(listExpr, locals);
        checks.push(`for (const ${itemVar} of ((${compiledList}) || [])) {`);
        openedForBlock = true;
        nextLocals.push(itemVar);
        if (indexVar && indexVar !== '__idx') {
          checks.push(`const ${indexVar}: number = 0; void ${indexVar};`);
          nextLocals.push(indexVar);
        }
        if (trackExprRaw) {
          checks.push(`void (${resolveExpr(trackExprRaw, nextLocals)});`);
        }
      } catch {
        // Invalid *for syntax will be reported by template-compiler
      }
    }

    for (const [attr, val] of node.attributes.entries()) {
      const foreignHint = getForeignSyntaxHint(node.tagName, attr);
      if (foreignHint) {
        const hintTarget = htmlFilePath ?? tsFilePath;
        const hintLoc = node.line !== undefined ? `:${node.line}:${node.column ?? 1}` : '';
        hintErrors.push(`[Template Syntax Hint] in ${hintTarget}${hintLoc}: ${foreignHint}`);
        continue;
      }
      if (attr === '*for' || attr === '*if' || attr === '*else' || attr === '*else-if' || attr === '*default' || attr === '*empty' || attr === '*defer') continue;
      if (attr === '*switch' || attr === '*case') {
        checks.push(`void (${resolveExpr(val, nextLocals)});`);
        continue;
      }

      if (node.tagName === 'router-link' && routeUnion) {
        if (attr === 'to') {
          checks.push(`__checkRoutePath(${JSON.stringify(val)});`);
          continue;
        }
        if (attr === '[to]') {
          const compiledTo = preserveStringConcatLiterals(resolveExpr(val, nextLocals));
          checks.push(`__checkRoutePath(${compiledTo});`);
          continue;
        }
      }

      if (attr.startsWith('[(') && attr.endsWith(')]')) {
        const compiled = resolveExpr(val, nextLocals);
        checks.push(`${compiled} = ${compiled};`);
      } else if (attr.startsWith('use:')) {
        if (val.trim()) {
          checks.push(`void (${resolveExpr(val, nextLocals)});`);
        }
      } else if (attr.startsWith('[')) {
        checks.push(`void (${resolveExpr(val, nextLocals)});`);
      } else if (attr.startsWith('@')) {
        const trimmedVal = val.trim();
        if (trimmedVal.includes(';') && !/^(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>/.test(trimmedVal)) {
          checks.push(`{ ${compileStatements(trimmedVal, nextLocals)} }`);
        } else if (trimmedVal) {
          checks.push(`void (${resolveExpr(trimmedVal, nextLocals)});`);
        }
      }
    }

    extractChildren(node.children, nextLocals);

    if (openedForBlock) {
      checks.push(`}`);
    }
  }

  function extract(node: ParsedNode, locals: string[] = []) {
    if (node.type === 'text') {
      for (const expr of extractInterpolations(node.text)) {
        checks.push(`void (${resolveExpr(expr, locals)});`);
      }
      return;
    }

    if (node.type === 'element') {
      const ifAttr = node.attributes.get('*if');
      if (ifAttr) {
        const compiledIf = resolveExpr(ifAttr, locals);
        checks.push(`if (${compiledIf}) {`);
        extractElementBody(node, locals);
        checks.push(`}`);
        return;
      }
      extractElementBody(node, locals);
    }
  }

  extractChildren(nodes, []);

  const routeCheckDecl = routeUnion
    ? `
    type __YaffaRegisteredRoute = ${routeUnion};
    type __YaffaRoutePath = __YaffaRegisteredRoute | \`\${__YaffaRegisteredRoute}?\${string}\` | \`\${__YaffaRegisteredRoute}#\${string}\`;
    declare function __checkRoutePath(path: __YaffaRoutePath): void;`
    : `declare function __checkRoutePath(path: string): void;`;

  const virtualCode = `${tsCode}
    declare function __pipe(name: string, value: unknown, ...args: unknown[]): unknown;
    ${routeCheckDecl}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    export function __templateTypeCheck(ctx: ${className}, $event: any) {
      void ctx;
      void $event;
      ${checks.join('\n')}
    }
  `;

  const checkFilePath = `${tsFilePath}.__check.ts`;
  const project = getTsProject();
  const sourceFile = project.createSourceFile(checkFilePath, virtualCode, {
    overwrite: true
  });

  const diagnostics = sourceFile.getPreEmitDiagnostics().filter(d => {
    const code = d.getCode();
    return code !== 2307 && code !== 1219 && code !== 6059 && code !== 6133;
  });

  const messages = diagnostics.map(d => {
    const msg = d.getMessageText();
    const text = typeof msg === 'string' ? msg : msg.getMessageText();
    const start = d.getStart();
    if (start !== undefined && start < tsCode.length) {
      const { line, column } = sourceFile.getLineAndColumnAtPos(start);
      return `[Type Error] in ${tsFilePath}:${line}:${column}: ${text}`;
    }
    return `[Template Type Error] in ${tsFilePath}: ${text}`;
  });

  project.removeSourceFile(sourceFile);
  return [...hintErrors, ...messages];
}

/**
 * Loads `.d.ts` ambient/module augmentation files (e.g. `src/yaffa-routes.d.ts`, `src/yaffa-api.d.ts`)
 * into the shared `ts-morph` project so typechecking sees generated route and API types.
 */
export function loadProjectDeclarationFiles(dtsPaths: string[]): void {
  const project = getTsProject();
  for (const dtsPath of dtsPaths) {
    const absPath = path.resolve(dtsPath);
    if (!fs.existsSync(absPath)) continue;
    const content = fs.readFileSync(absPath, 'utf-8');
    project.createSourceFile(absPath, content, { overwrite: true });
  }
}

/**
 * Typechecks a standalone TypeScript file (service, store, guard, resolver, module, etc.)
 * using the shared `ts-morph` project.
 */
export function typeCheckSourceFile(tsFilePath: string, tsCode: string): string[] {
  const project = getTsProject();
  const absPath = path.resolve(tsFilePath);
  const sourceFile = project.createSourceFile(absPath, tsCode, {
    overwrite: true
  });

  const diagnostics = sourceFile.getPreEmitDiagnostics().filter(d => {
    const code = d.getCode();
    return code !== 2307 && code !== 1219 && code !== 6059 && code !== 6133;
  });

  return diagnostics.map(d => {
    const msg = d.getMessageText();
    const start = d.getStart();
    const loc =
      start !== undefined
        ? (() => {
            const { line, column } = sourceFile.getLineAndColumnAtPos(start);
            return `:${line}:${column}`;
          })()
        : '';
    return `[Type Error] in ${tsFilePath}${loc}: ${
      typeof msg === 'string' ? msg : msg.getMessageText()
    }`;
  });
}
