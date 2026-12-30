import * as parser from '@babel/parser';
import traverseModule, { NodePath } from '@babel/traverse';
import generateModule from '@babel/generator';
import * as t from '@babel/types';

type TraverseFn = typeof traverseModule;
type GenerateFn = typeof generateModule;

const traverse: TraverseFn =
  (traverseModule as unknown as { default?: TraverseFn }).default ?? traverseModule;
const generate: GenerateFn =
  (generateModule as unknown as { default?: GenerateFn }).default ?? generateModule;

const GLOBALS = new Set([
  'Math', 'Date', 'JSON', 'Array', 'Object', 'String', 'Number', 'Boolean',
  'Error', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'RegExp', 'Symbol', 'BigInt', 'Intl',
  'ArrayBuffer', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Uint32Array', 'Float32Array', 'Float64Array',
  'TextEncoder', 'TextDecoder', 'Reflect', 'Proxy', 'AbortController', 'AbortSignal', 'DOMParser',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'atob', 'btoa',
  'console', 'window', 'document', 'globalThis', 'navigator', 'location', 'history', 'performance',
  'localStorage', 'sessionStorage', 'URL', 'URLSearchParams', 'FormData', 'Blob', 'File',
  'Headers', 'Request', 'Response', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent',
  'InputEvent', 'FocusEvent', 'PointerEvent', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement',
  'HTMLTextAreaElement', 'HTMLButtonElement', 'HTMLFormElement', 'Element', 'Node',
  'IntersectionObserver', 'ResizeObserver',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'queueMicrotask',
  'fetch', 'crypto', 'structuredClone',
  'undefined', 'null', 'true', 'false', 'NaN', 'Infinity'
]);

function canStartRegex(prevNonWs: string): boolean {
  if (!prevNonWs) return true;
  return '=(,[!&|?:;+-%*~^<>'.includes(prevNonWs);
}

function skipRegexLiteral(src: string, start: number): number {
  let i = start + 1;
  let inCharClass = false;
  let escaped = false;
  while (i < src.length) {
    const ch = src[i];
    if (escaped) {
      escaped = false;
      i++;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      i++;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      i++;
      continue;
    }
    if (ch === ']') {
      inCharClass = false;
      i++;
      continue;
    }
    if (ch === '/' && !inCharClass) {
      i++;
      while (i < src.length && /[a-z]/i.test(src[i])) i++;
      return i;
    }
    i++;
  }
  return src.length;
}

function isInAsTypePosition(before: string): boolean {
  return /\bas\s+[\w.<>\[\],|&](?:[\w.<>\[\],\s|&]*[\w.<>\[\],|&])?\s*$/.test(before);
}

function splitPipes(expr: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  let prevNonWs = '';

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
        prevNonWs = ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      escaped = false;
      current += ch;
      continue;
    }
    if (ch === '/' && expr[i + 1] !== '/' && expr[i + 1] !== '*' && canStartRegex(prevNonWs)) {
      const end = skipRegexLiteral(expr, i);
      current += expr.slice(i, end);
      i = end - 1;
      prevNonWs = '/';
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;

    if (
      ch === '|' &&
      depth === 0 &&
      expr[i + 1] !== '|' &&
      expr[i - 1] !== '|' &&
      expr[i + 1] !== '=' &&
      !isInAsTypePosition(current)
    ) {
      parts.push(current.trim());
      current = '';
      prevNonWs = '|';
      continue;
    }
    current += ch;
    if (!/\s/.test(ch)) prevNonWs = ch;
  }
  parts.push(current.trim());
  return parts;
}

function splitPipeArgs(segment: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let ternaryDepth = 0;
  let quote: string | null = null;
  let escaped = false;
  let prevNonWs = '';

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
        prevNonWs = ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      escaped = false;
      current += ch;
      continue;
    }
    if (ch === '/' && segment[i + 1] !== '/' && segment[i + 1] !== '*' && canStartRegex(prevNonWs)) {
      const end = skipRegexLiteral(segment, i);
      current += segment.slice(i, end);
      i = end - 1;
      prevNonWs = '/';
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;

    if (
      depth === 0 &&
      ch === '?' &&
      segment[i + 1] !== '.' &&
      segment[i + 1] !== '?' &&
      segment[i - 1] !== '?'
    ) {
      ternaryDepth++;
      current += ch;
      prevNonWs = ch;
      continue;
    }

    if (ch === ':' && depth === 0) {
      if (ternaryDepth > 0) {
        ternaryDepth--;
        current += ch;
        prevNonWs = ch;
        continue;
      }
      parts.push(current.trim());
      current = '';
      prevNonWs = ':';
      continue;
    }
    current += ch;
    if (!/\s/.test(ch)) prevNonWs = ch;
  }
  parts.push(current.trim());
  return parts;
}

function isInsideNestedNonArrowFunction(path: NodePath): boolean {
  let curr: NodePath | null = path.parentPath;
  while (curr) {
    if (curr.isFunctionExpression() || curr.isObjectMethod() || curr.isClassMethod() || curr.isFunctionDeclaration()) {
      return true;
    }
    curr = curr.parentPath;
  }
  return false;
}

function isAssignmentLValue(path: NodePath<t.Identifier>): boolean {
  const parent = path.parentPath;
  if (!parent) return false;
  if (parent.isAssignmentExpression() && parent.node.left === path.node) return true;
  if (parent.isUpdateExpression() && parent.node.argument === path.node) return true;

  // Walk upward through destructuring patterns inside an AssignmentExpression.left
  let child: NodePath = path;
  let curr: NodePath | null = parent;
  while (curr) {
    if (curr.isAssignmentExpression() && curr.node.left === child.node) {
      return true;
    }
    if (
      curr.isArrayPattern() ||
      curr.isObjectPattern() ||
      curr.isRestElement() ||
      (curr.isAssignmentPattern() && curr.node.left === child.node) ||
      (curr.isObjectProperty() && curr.node.value === child.node && curr.parentPath?.isObjectPattern())
    ) {
      child = curr;
      curr = curr.parentPath;
      continue;
    }
    break;
  }
  return false;
}

function rewriteAstToCtx(ast: t.File, localVars: string[]): void {
  const localSet = new Set([...localVars, '$event', 'ctx', '__pipe']);

  traverse(ast, {
    ThisExpression(path: NodePath<t.ThisExpression>) {
      if (isInsideNestedNonArrowFunction(path)) return;
      path.replaceWith(t.identifier('ctx'));
    },
    Identifier(path: NodePath<t.Identifier>) {
      const name: string = path.node.name;

      if (localSet.has(name) || GLOBALS.has(name) || path.scope.hasBinding(name)) return;
      if (path.findParent(p => p.isTSType())) return;

      const isLValue = isAssignmentLValue(path);
      if (!path.isReferencedIdentifier() && !isLValue) return;

      if (
        path.parentPath.isMemberExpression() &&
        path.parentPath.node.property === path.node &&
        !path.parentPath.node.computed
      ) {
        return;
      }

      if (
        path.parentPath.isObjectProperty() &&
        path.parentPath.node.key === path.node &&
        !path.parentPath.node.computed
      ) {
        if (path.parentPath.node.shorthand && path.parentPath.node.value === path.node) {
          // Ensure `{ a } = obj` and `{ a }` keep property key `a` when value becomes `ctx.a`
          path.parentPath.node.shorthand = false;
          path.parentPath.node.value = t.memberExpression(t.identifier('ctx'), t.identifier(name));
          path.skip();
        }
        return;
      }

      path.replaceWith(t.memberExpression(t.identifier('ctx'), t.identifier(name)));
      path.skip();
    }
  });
}

/**
 * Compiles a template expression (including pipe syntax `a | pipe:arg`) into JavaScript referencing `ctx.*`
 * while preserving local loop variables, `$event`, arrow parameters, and built-in globals.
 */
export function compileExpression(expr: string, localVars: string[] = []): string {
  const trimmed = expr.trim();
  if (!trimmed) return '';

  const pipeSegments = splitPipes(trimmed);
  if (pipeSegments.length > 1) {
    let result = compileExpression(pipeSegments[0], localVars);
    for (let i = 1; i < pipeSegments.length; i++) {
      const [pipeName, ...rawArgs] = splitPipeArgs(pipeSegments[i]);
      const compiledArgs = rawArgs.map(arg => compileExpression(arg, localVars));
      const argsList = [result, ...compiledArgs].join(', ');
      result = `__pipe(${JSON.stringify(pipeName)}, ${argsList})`;
    }
    return result;
  }

  const ast = parser.parse(`(\n${trimmed}\n)`, {
    sourceType: 'module',
    plugins: ['typescript']
  });

  rewriteAstToCtx(ast, localVars);

  const stmt = ast.program.body[0] as t.ExpressionStatement;
  const code = generate(stmt.expression).code;
  if (t.isAssignmentExpression(stmt.expression) && t.isObjectPattern(stmt.expression.left)) {
    return `(${code})`;
  }
  return code;
}

/**
 * Compiles one or more semicolon-separated template event statements into JavaScript referencing `ctx.*`.
 */
export function compileStatements(code: string, localVars: string[] = []): string {
  const trimmed = code.trim();
  if (!trimmed) return '';

  const ast = parser.parse(trimmed, {
    sourceType: 'module',
    plugins: ['typescript']
  });

  rewriteAstToCtx(ast, localVars);

  return generate(ast).code;
}
