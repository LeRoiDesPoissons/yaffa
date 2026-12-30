import ts from '@typescript/typescript6';
import { findInterpolationEnd } from '../compiler/html-parser';

export interface LoopLocal {
  name: string;
  listExpr: string;
  indexName?: string;
}

export type TemplateCursorContext =
  | {
      kind: 'expression';
      expr: string;
      exprStart: number;
      cursorInExpr: number;
      locals: LoopLocal[];
      attrName?: string;
      tagName?: string;
    }
  | {
      kind: 'pipe-name';
      prefix: string;
      fullName: string;
      start: number;
      end: number;
    }
  | {
      kind: 'router-to';
      value: string;
      valueStart: number;
      valueEnd: number;
    }
  | {
      kind: 'tag-name';
      prefix: string;
      fullName: string;
      start: number;
      end: number;
    }
  | {
      kind: 'attr-name';
      tagName: string;
      prefix: string;
      fullName: string;
      start: number;
      end: number;
    }
  | { kind: 'none' };

export interface TemplateExpressionSpan {
  expr: string;
  start: number;
  end: number;
  locals: LoopLocal[];
  tagName?: string;
  attrName?: string;
}

export interface TemplateTagOccurrence {
  tagName: string;
  tagStart: number;
  tagEnd: number;
  staticTo?: { value: string; start: number; end: number };
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

const GLOBALS = new Set([
  'Math', 'Date', 'JSON', 'Array', 'Object', 'String', 'Number', 'Boolean',
  'Error', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'RegExp', 'Symbol', 'BigInt', 'Intl',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'atob', 'btoa',
  'console', 'window', 'document', 'globalThis', 'navigator', 'location',
  'localStorage', 'sessionStorage', 'URL', 'URLSearchParams', 'FormData', 'Blob', 'File',
  'Headers', 'Request', 'Response', 'Event', 'CustomEvent', 'HTMLElement',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'fetch', 'crypto', 'structuredClone',
  'undefined', 'null', 'true', 'false', 'NaN', 'Infinity', 'this', '$event'
]);

export function parseForExpression(forAttr: string): LoopLocal | null {
  const parts = forAttr.split(';').map(s => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const ofIdx = parts[0].indexOf(' of ');
  if (ofIdx === -1) return null;
  const name = parts[0].slice(0, ofIdx).trim().replace(/^(?:let|const)\s+/, '');
  const listExpr = parts[0].slice(ofIdx + 4).trim();
  if (!name || !listExpr) return null;

  let indexName: string | undefined;
  for (let p = 1; p < parts.length; p++) {
    if (parts[p].startsWith('index as ')) {
      indexName = parts[p].replace('index as ', '').trim();
    }
  }
  return { name, listExpr, indexName };
}

function collectEnclosingLocals(html: string, targetOffset: number): LoopLocal[] {
  const stack: Array<{ tagName: string; local?: LoopLocal }> = [];
  let i = 0;
  const len = Math.min(html.length, targetOffset);

  while (i < len) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (html[i] !== '<') {
      i++;
      continue;
    }
    if (html[i + 1] === '/') {
      const closeEnd = html.indexOf('>', i + 2);
      if (closeEnd === -1 || closeEnd >= targetOffset) break;
      const closeName = html.slice(i + 2, closeEnd).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tagName === closeName) {
          stack.length = s;
          break;
        }
      }
      i = closeEnd + 1;
      continue;
    }

    let j = i + 1;
    while (j < html.length && /[a-zA-Z0-9-]/.test(html[j])) j++;
    const tagName = html.slice(i + 1, j).toLowerCase();
    if (!tagName) {
      i++;
      continue;
    }

    let quote: string | null = null;
    let tagEnd = j;
    while (tagEnd < html.length) {
      const ch = html[tagEnd];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      tagEnd++;
    }

    const tagContent = html.slice(j, tagEnd);
    const forMatch = tagContent.match(/\*for\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    const local = forMatch ? parseForExpression(forMatch[1] ?? forMatch[2] ?? '') ?? undefined : undefined;
    const selfClosing = tagContent.trimEnd().endsWith('/') || VOID_TAGS.has(tagName);

    // If cursor is inside this opening tag itself, include its *for local (for sibling attrs like [task]="item")
    if (targetOffset >= i && targetOffset <= tagEnd) {
      if (local) stack.push({ tagName, local });
      break;
    }

    if (!selfClosing) {
      stack.push({ tagName, local });
    }
    i = tagEnd + 1;
  }

  return stack.flatMap(entry => (entry.local ? [entry.local] : []));
}

function isExpressionAttribute(attrName: string): boolean {
  return (
    attrName === '*if' ||
    attrName === '*else-if' ||
    attrName === '*for' ||
    attrName === '*switch' ||
    attrName === '*case' ||
    attrName.startsWith('use:') ||
    attrName.startsWith('[') ||
    attrName.startsWith('@')
  );
}

/**
 * Resolves the template cursor context at `offset` within an HTML document.
 */
export function getTemplateCursorContext(html: string, offset: number): TemplateCursorContext {
  const locals = collectEnclosingLocals(html, offset);

  // 1. Check if cursor is inside a {{ ... }} interpolation (outside of an HTML tag)
  const before = html.slice(0, offset);
  const lastOpenBrace = before.lastIndexOf('{{');
  const lastCloseBrace = before.lastIndexOf('}}');
  if (lastOpenBrace > lastCloseBrace) {
    const closeAfter = html.indexOf('}}', offset);
    const exprStart = lastOpenBrace + 2;
    const exprEnd = closeAfter === -1 ? html.length : closeAfter;
    const fullExpr = html.slice(exprStart, exprEnd);
    const cursorInFull = offset - exprStart;

    // Check if cursor is right after a pipe `|`
    const beforeInExpr = fullExpr.slice(0, cursorInFull);
    const pipeMatch = beforeInExpr.match(/(?:^|[^|])\|\s*([a-zA-Z0-9_]*)$/);
    if (pipeMatch) {
      const prefix = pipeMatch[1] ?? '';
      let pipeEnd = offset;
      while (pipeEnd < exprEnd && /[a-zA-Z0-9_]/.test(html[pipeEnd])) pipeEnd++;
      const pipeStart = offset - prefix.length;
      return {
        kind: 'pipe-name',
        prefix,
        fullName: html.slice(pipeStart, pipeEnd),
        start: pipeStart,
        end: pipeEnd
      };
    }

    // Strip trailing pipe segment for expression probing if cursor is before `|`
    const pipeIdx = findTopLevelPipe(fullExpr);
    if (pipeIdx !== -1 && cursorInFull <= pipeIdx) {
      return {
        kind: 'expression',
        expr: fullExpr.slice(0, pipeIdx),
        exprStart,
        cursorInExpr: cursorInFull,
        locals
      };
    }

    return {
      kind: 'expression',
      expr: fullExpr,
      exprStart,
      cursorInExpr: cursorInFull,
      locals
    };
  }

  // 2. Check if cursor is inside an HTML opening tag `<tag ...>`
  const lastLt = findEnclosingOpenTagStart(html, offset);
  if (lastLt !== -1) {
    const tagChunk = html.slice(lastLt + 1, offset);
    // Typing tag name right after `<`
    if (/^[a-zA-Z0-9-]*$/.test(tagChunk)) {
      let nameEnd = offset;
      while (nameEnd < html.length && /[a-zA-Z0-9-]/.test(html[nameEnd])) nameEnd++;
      return {
        kind: 'tag-name',
        prefix: tagChunk,
        fullName: html.slice(lastLt + 1, nameEnd),
        start: lastLt + 1,
        end: nameEnd
      };
    }

    const tagNameMatch = tagChunk.match(/^([a-zA-Z0-9-]+)/);
    const tagName = tagNameMatch ? tagNameMatch[1].toLowerCase() : '';

    // Scan attributes inside the tag up to the closing `>`
    const tagEnd = findTagEnd(html, lastLt + 1);
    const attrScan = scanTagAttributes(html, lastLt + 1 + tagName.length, tagEnd);

    for (const attr of attrScan) {
      if (attr.valueStart !== undefined && offset >= attr.valueStart && offset <= attr.valueEnd!) {
        if (tagName === 'router-link' && attr.name === 'to') {
          return {
            kind: 'router-to',
            value: attr.value ?? '',
            valueStart: attr.valueStart,
            valueEnd: attr.valueEnd!
          };
        }

        if (isExpressionAttribute(attr.name)) {
          if (attr.name === '*for') {
            return resolveForAttributeContext(attr.value ?? '', attr.valueStart, offset, locals, tagName);
          }
          return {
            kind: 'expression',
            expr: attr.value ?? '',
            exprStart: attr.valueStart,
            cursorInExpr: offset - attr.valueStart,
            locals,
            attrName: attr.name,
            tagName
          };
        }
        return { kind: 'none' };
      }

      if (offset >= attr.nameStart && offset <= attr.nameEnd) {
        return {
          kind: 'attr-name',
          tagName,
          prefix: html.slice(attr.nameStart, offset),
          fullName: attr.name,
          start: attr.nameStart,
          end: attr.nameEnd
        };
      }
    }

    // Cursor in whitespace inside tag (ready to type a new attribute)
    return {
      kind: 'attr-name',
      tagName,
      prefix: '',
      fullName: '',
      start: offset,
      end: offset
    };
  }

  return { kind: 'none' };
}

function resolveForAttributeContext(
  val: string,
  valStart: number,
  offset: number,
  outerLocals: LoopLocal[],
  tagName: string
): TemplateCursorContext {
  const rel = offset - valStart;
  const semiIdx = val.indexOf(';');
  const firstPart = semiIdx === -1 ? val : val.slice(0, semiIdx);
  const ofIdx = firstPart.indexOf(' of ');

  if (ofIdx !== -1 && rel >= ofIdx + 4 && (semiIdx === -1 || rel <= semiIdx)) {
    const listStart = valStart + ofIdx + 4;
    const listExpr = firstPart.slice(ofIdx + 4);
    return {
      kind: 'expression',
      expr: listExpr,
      exprStart: listStart,
      cursorInExpr: offset - listStart,
      locals: outerLocals,
      attrName: '*for',
      tagName
    };
  }

  const trackMatch = val.match(/trackBy\s*:\s*/);
  if (trackMatch && trackMatch.index !== undefined) {
    const trackExprStart = valStart + trackMatch.index + trackMatch[0].length;
    const afterTrack = val.slice(trackMatch.index + trackMatch[0].length);
    const nextSemi = afterTrack.indexOf(';');
    const trackExpr = nextSemi === -1 ? afterTrack : afterTrack.slice(0, nextSemi);
    if (offset >= trackExprStart && offset <= trackExprStart + trackExpr.length) {
      const local = parseForExpression(val);
      return {
        kind: 'expression',
        expr: trackExpr,
        exprStart: trackExprStart,
        cursorInExpr: offset - trackExprStart,
        locals: local ? [...outerLocals, local] : outerLocals,
        attrName: '*for',
        tagName
      };
    }
  }

  return { kind: 'none' };
}

function findTopLevelPipe(expr: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote && expr[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === '|' && depth === 0 && expr[i - 1] !== '|' && expr[i + 1] !== '|') {
      return i;
    }
  }
  return -1;
}

function findEnclosingOpenTagStart(html: string, offset: number): number {
  let quote: string | null = null;
  let lastTagStart = -1;
  for (let i = 0; i < offset; i++) {
    const ch = html[i];
    if (lastTagStart !== -1) {
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        lastTagStart = -1;
      }
    } else if (ch === '<' && html[i + 1] !== '/' && html[i + 1] !== '!') {
      lastTagStart = i;
    }
  }
  return lastTagStart;
}

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return html.length;
}

interface ScannedAttr {
  name: string;
  nameStart: number;
  nameEnd: number;
  value?: string;
  valueStart?: number;
  valueEnd?: number;
}

function scanTagAttributes(html: string, start: number, end: number): ScannedAttr[] {
  const result: ScannedAttr[] = [];
  let i = start;
  while (i < end) {
    while (i < end && /\s/.test(html[i])) i++;
    if (i >= end || html[i] === '/') {
      i++;
      continue;
    }
    const nameStart = i;
    while (i < end && !/[\s=/>]/.test(html[i])) i++;
    const nameEnd = i;
    const name = html.slice(nameStart, nameEnd);
    if (!name) {
      i++;
      continue;
    }
    while (i < end && /\s/.test(html[i])) i++;
    if (html[i] === '=') {
      i++;
      while (i < end && /\s/.test(html[i])) i++;
      if (html[i] === '"' || html[i] === "'") {
        const quote = html[i++];
        const valueStart = i;
        while (i < end && html[i] !== quote) i++;
        const valueEnd = i;
        const value = html.slice(valueStart, valueEnd);
        if (i < end) i++;
        result.push({ name, nameStart, nameEnd, value, valueStart, valueEnd });
      } else {
        const valueStart = i;
        while (i < end && !/[\s>]/.test(html[i])) i++;
        const valueEnd = i;
        result.push({ name, nameStart, nameEnd, value: html.slice(valueStart, valueEnd), valueStart, valueEnd });
      }
    } else {
      result.push({ name, nameStart, nameEnd });
    }
  }
  return result;
}

export interface RewrittenExpression {
  code: string;
  mapHtmlToTs(htmlOffsetInExpr: number): number;
  mapTsToHtml(tsOffsetInExpr: number): number;
}

/**
 * Rewrites root component identifiers in a template expression by inserting `this.`
 * while maintaining exact bi-directional character offset mappings for IDE hover/completion/definition.
 */
export function rewriteExpressionWithOffsets(expr: string, localNames: string[]): RewrittenExpression {
  const localSet = new Set(localNames);
  const insertions: number[] = [];

  // Use TypeScript's own scanner so strings, templates, regexes, and identifiers are tokenized accurately
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, ts.LanguageVariant.Standard, expr);
  let prevToken: ts.SyntaxKind = ts.SyntaxKind.Unknown;
  let token = scanner.scan();

  // Also detect simple arrow function parameter names `(x, y) =>` or `x =>`
  const arrowParams = new Set<string>();
  const arrowRegex = /(?:\(([^)]*)\)|([a-zA-Z_$][\w$]*))\s*=>/g;
  let am: RegExpExecArray | null;
  while ((am = arrowRegex.exec(expr)) !== null) {
    const raw = am[1] ?? am[2] ?? '';
    raw.split(',').forEach(p => {
      const id = p.trim().split(/[:=]/)[0].trim();
      if (id) arrowParams.add(id);
    });
  }

  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (token === ts.SyntaxKind.Identifier) {
      const start = scanner.getTokenPos();
      const text = scanner.getTokenText();
      const tokenEnd = scanner.getTextPos();

      // Peek next non-trivia character to check if this identifier is an object literal key (`foo: ...`)
      let nextCharIdx = tokenEnd;
      while (nextCharIdx < expr.length && /\s/.test(expr[nextCharIdx])) nextCharIdx++;
      const isObjKey =
        expr[nextCharIdx] === ':' &&
        (prevToken === ts.SyntaxKind.OpenBraceToken || prevToken === ts.SyntaxKind.CommaToken);

      const isPropertyAccess =
        prevToken === ts.SyntaxKind.DotToken ||
        prevToken === ts.SyntaxKind.QuestionDotToken;

      if (
        !isPropertyAccess &&
        !isObjKey &&
        !localSet.has(text) &&
        !arrowParams.has(text) &&
        !GLOBALS.has(text)
      ) {
        insertions.push(start);
      }
    }

    if (token !== ts.SyntaxKind.WhitespaceTrivia && token !== ts.SyntaxKind.NewLineTrivia) {
      prevToken = token;
    }
    token = scanner.scan();
  }

  let code = '';
  let last = 0;
  for (const pos of insertions) {
    code += expr.slice(last, pos) + 'this.';
    last = pos;
  }
  code += expr.slice(last);

  return {
    code,
    mapHtmlToTs(htmlOffset: number): number {
      let shift = 0;
      for (const pos of insertions) {
        if (pos <= htmlOffset) shift += 5;
        else break;
      }
      return htmlOffset + shift;
    },
    mapTsToHtml(tsOffset: number): number {
      let htmlPos = tsOffset;
      for (const pos of insertions) {
        if (pos <= htmlPos - 5) htmlPos -= 5;
        else if (pos < htmlPos) return pos;
        else break;
      }
      return Math.max(0, htmlPos);
    }
  };
}

/**
 * Extracts all template expressions and custom/router-link tags with source offsets for live diagnostics.
 */
export function extractTemplateSpans(html: string): {
  expressions: TemplateExpressionSpan[];
  tags: TemplateTagOccurrence[];
} {
  const expressions: TemplateExpressionSpan[] = [];
  const tags: TemplateTagOccurrence[] = [];

  let i = 0;
  const len = html.length;
  while (i < len) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    if (html[i] === '{' && html[i + 1] === '{') {
      const close = findInterpolationEnd(html, i + 2);
      if (close !== -1) {
        const raw = html.slice(i + 2, close);
        const pipeIdx = findTopLevelPipe(raw);
        const expr = pipeIdx === -1 ? raw : raw.slice(0, pipeIdx);
        if (expr.trim()) {
          expressions.push({
            expr,
            start: i + 2,
            end: i + 2 + expr.length,
            locals: collectEnclosingLocals(html, i)
          });
        }
        i = close + 2;
        continue;
      }
    }

    if (html[i] === '<' && html[i + 1] !== '/' && html[i + 1] !== '!') {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9-]/.test(html[j])) j++;
      const tagName = html.slice(i + 1, j).toLowerCase();
      if (tagName) {
        const tagEnd = findTagEnd(html, j);
        const attrs = scanTagAttributes(html, j, tagEnd);
        const locals = collectEnclosingLocals(html, i + 1);
        const tagOcc: TemplateTagOccurrence = { tagName, tagStart: i + 1, tagEnd: j };

        for (const attr of attrs) {
          if (tagName === 'router-link' && attr.name === 'to' && attr.valueStart !== undefined) {
            tagOcc.staticTo = {
              value: attr.value ?? '',
              start: attr.valueStart,
              end: attr.valueEnd!
            };
          } else if (attr.valueStart !== undefined && isExpressionAttribute(attr.name)) {
            if (attr.name === '*for') {
              const val = attr.value ?? '';
              const parsed = parseForExpression(val);
              if (parsed) {
                const ofIdx = val.indexOf(' of ');
                const listStart = attr.valueStart + ofIdx + 4;
                expressions.push({
                  expr: parsed.listExpr,
                  start: listStart,
                  end: listStart + parsed.listExpr.length,
                  locals: collectEnclosingLocals(html, i),
                  tagName,
                  attrName: '*for'
                });
              }
            } else if ((attr.value ?? '').trim()) {
              expressions.push({
                expr: attr.value ?? '',
                start: attr.valueStart,
                end: attr.valueEnd!,
                locals,
                tagName,
                attrName: attr.name
              });
            }
          }
        }

        tags.push(tagOcc);
        i = tagEnd + 1;
        continue;
      }
    }
    i++;
  }

  return { expressions, tags };
}
