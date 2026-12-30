import { ParsedElement, ParsedNode } from './types';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  times: '\u00D7',
  bull: '\u2022'
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#X[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = parseInt(entity.slice(2), 16);
      return Number.isNaN(code) || code < 0 || code > 0x10ffff ? match : String.fromCodePoint(code);
    }
    if (entity.startsWith('#')) {
      const code = parseInt(entity.slice(1), 10);
      return Number.isNaN(code) || code < 0 || code > 0x10ffff ? match : String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(ENTITY_MAP, entity) ? ENTITY_MAP[entity] : match;
  });
}

/**
 * Given `openIdx` pointing at `{{`, returns the index of the matching closing `}}`
 * while properly skipping quotes, escaped backslashes, nested `{}` braces, and template literals.
 * Returns `-1` if no matching `}}` is found.
 */
export function findInterpolationEnd(src: string, openIdx: number): number {
  const len = src.length;
  let i = openIdx + 2;
  let braceDepth = 0;
  let quote: string | null = null;
  let escaped = false;

  while (i < len) {
    const ch = src[i];
    if (quote) {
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
      if (ch === quote) {
        quote = null;
        i++;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      escaped = false;
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) {
        braceDepth--;
        i++;
        continue;
      }
      if (src[i + 1] === '}') {
        return i;
      }
    }
    i++;
  }
  return -1;
}

function decodeTextOutsideInterpolations(rawText: string): string {
  if (!rawText.includes('{{')) return decodeEntities(rawText);
  let out = '';
  let i = 0;
  while (i < rawText.length) {
    const open = rawText.indexOf('{{', i);
    if (open === -1) {
      out += decodeEntities(rawText.slice(i));
      break;
    }
    out += decodeEntities(rawText.slice(i, open));
    const close = findInterpolationEnd(rawText, open);
    if (close === -1) {
      out += rawText.slice(open);
      break;
    }
    out += rawText.slice(open, close + 2);
    i = close + 2;
  }
  return out;
}

function buildLineOffsets(src: string): number[] {
  const offsets = [0];
  for (let k = 0; k < src.length; k++) {
    if (src[k] === '\n') offsets.push(k + 1);
  }
  return offsets;
}

function getLineCol(offsets: number[], index: number): { line: number; column: number } {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] <= index) lo = mid + 1;
    else hi = mid - 1;
  }
  const lineIdx = Math.max(0, hi);
  return { line: lineIdx + 1, column: index - offsets[lineIdx] + 1 };
}

function findNextTagStart(src: string, start: number): number {
  const len = src.length;
  let i = start;
  while (i < len) {
    if (src[i] === '{' && src[i + 1] === '{') {
      const close = findInterpolationEnd(src, i);
      if (close === -1) return len;
      i = close + 2;
      continue;
    }
    if (src[i] === '<') return i;
    i++;
  }
  return len;
}

function isInSvgContext(stack: ParsedElement[]): boolean {
  for (let s = stack.length - 1; s >= 1; s--) {
    const lower = stack[s].tagName.toLowerCase();
    if (lower === 'foreignobject') return false;
    if (lower === 'svg') return true;
  }
  return false;
}

/**
 * Parses a Yaffa component HTML template into a lightweight AST with 1-based line and column locations.
 */
export function parseTemplateHTML(html: string): ParsedNode[] {
  const lineOffsets = buildLineOffsets(html);
  const root: ParsedElement = {
    type: 'element',
    tagName: 'root',
    attributes: new Map(),
    children: []
  };
  const stack: ParsedElement[] = [root];

  let i = 0;
  const len = html.length;

  while (i < len) {
    if (html[i] !== '<') {
      const end = findNextTagStart(html, i);
      const rawText = html.slice(i, end);
      if (rawText.trim()) {
        const loc = getLineCol(lineOffsets, i);
        const text = decodeTextOutsideInterpolations(rawText);
        stack[stack.length - 1].children.push({ type: 'text', text, ...loc });
      } else if (rawText.length > 0 && !/[\r\n]/.test(rawText)) {
        // Preserve single inline space between sibling inline elements (e.g. <span>A</span> <span>B</span>)
        const loc = getLineCol(lineOffsets, i);
        stack[stack.length - 1].children.push({ type: 'text', text: ' ', ...loc });
      }
      i = end;
      continue;
    }

    // HTML comments outside tags/interpolations
    if (html.startsWith('<!--', i)) {
      const commentEnd = html.indexOf('-->', i + 4);
      if (commentEnd === -1) break;
      i = commentEnd + 3;
      continue;
    }

    if (html[i + 1] === '/') {
      const closeEnd = html.indexOf('>', i + 2);
      if (closeEnd === -1) break;
      const closeName = html.slice(i + 2, closeEnd).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tagName.toLowerCase() === closeName) {
          stack.length = s;
          break;
        }
      }
      i = closeEnd + 1;
      continue;
    }

    // Tag names must begin with an ASCII letter (handles text like "Save <50%")
    if (i + 1 >= len || !/[a-zA-Z]/.test(html[i + 1])) {
      const loc = getLineCol(lineOffsets, i);
      stack[stack.length - 1].children.push({ type: 'text', text: '<', ...loc });
      i++;
      continue;
    }

    const tagStart = i;
    let j = i + 1;
    while (j < len && /[a-zA-Z0-9-]/.test(html[j])) j++;
    const rawTagName = html.slice(i + 1, j);
    const inSvg = isInSvgContext(stack);
    const tagName = inSvg ? rawTagName : rawTagName.toLowerCase();

    const attrs = new Map<string, string>();
    let isSelfClosing = false;

    while (j < len) {
      while (j < len && /\s/.test(html[j])) j++;
      if (j >= len) break;

      if (html[j] === '>') {
        j++;
        break;
      }
      if (html[j] === '/' && html[j + 1] === '>') {
        isSelfClosing = true;
        j += 2;
        break;
      }
      if (html[j] === '/') {
        j++;
        continue;
      }

      const nameStart = j;
      while (j < len && !/[\s=/>]/.test(html[j])) j++;
      const attrName = html.slice(nameStart, j);

      if (!attrName) {
        j++;
        continue;
      }

      while (j < len && /\s/.test(html[j])) j++;
      let attrVal = '';

      if (html[j] === '=') {
        j++;
        while (j < len && /\s/.test(html[j])) j++;
        if (html[j] === '"' || html[j] === "'") {
          const quote = html[j++];
          const valStart = j;
          while (j < len && html[j] !== quote) j++;
          attrVal = html.slice(valStart, j);
          if (j < len) j++;
        } else {
          const valStart = j;
          while (j < len && !/[\s>]/.test(html[j])) {
            if (html[j] === '/' && html[j + 1] === '>') break;
            j++;
          }
          attrVal = html.slice(valStart, j);
        }
      }

      const isDynamicAttr =
        attrName.startsWith('*') ||
        attrName.startsWith('[') ||
        attrName.startsWith('@') ||
        attrName.startsWith('use:') ||
        attrName.startsWith('#');
      attrs.set(attrName, isDynamicAttr ? attrVal : decodeEntities(attrVal));
    }

    const loc = getLineCol(lineOffsets, tagStart);
    const el: ParsedElement = {
      type: 'element',
      tagName,
      attributes: attrs,
      children: [],
      ...loc
    };

    stack[stack.length - 1].children.push(el);

    if (!isSelfClosing && !VOID_TAGS.has(el.tagName.toLowerCase())) {
      stack.push(el);
    }

    i = j;
  }

  return root.children;
}
