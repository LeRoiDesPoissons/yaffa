export type SharedStyleEntry = CSSStyleSheet | string;

const sharedStyles: SharedStyleEntry[] = [];
const activeRoots = new Set<ShadowRoot>();

function supportsAdoptedStyleSheets(root: ShadowRoot): boolean {
  return (
    typeof CSSStyleSheet !== 'undefined' &&
    typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
    'adoptedStyleSheets' in root
  );
}

/**
 * Creates a constructable `CSSStyleSheet` from CSS text, falling back to the raw CSS string
 * in environments without Constructable Stylesheets support.
 *
 * @example
 * ```ts
 * const themeSheet = createStyleSheet(':host { font-family: system-ui, sans-serif; }');
 * registerSharedStyles(themeSheet);
 * ```
 */
export function createStyleSheet(cssText: string): SharedStyleEntry {
  if (typeof CSSStyleSheet !== 'undefined' && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    return sheet;
  }
  return cssText;
}

/**
 * Applies all registered shared stylesheets to a component's ShadowRoot using `adoptedStyleSheets`
 * (or a deduplicated `<style data-yaffa-shared>` fallback).
 */
export function applySharedStyles(root: ShadowRoot): void {
  activeRoots.add(root);
  if (sharedStyles.length === 0) return;

  if (supportsAdoptedStyleSheets(root)) {
    const sheets: CSSStyleSheet[] = [];
    for (const entry of sharedStyles) {
      if (typeof entry === 'string') {
        const s = new CSSStyleSheet();
        s.replaceSync(entry);
        sheets.push(s);
      } else {
        sheets.push(entry);
      }
    }
    const existing = Array.from(root.adoptedStyleSheets || []);
    const merged = [...existing];
    for (const s of sheets) {
      if (!merged.includes(s)) merged.push(s);
    }
    root.adoptedStyleSheets = merged;
  } else if (typeof document !== 'undefined') {
    const existingFallback = root.querySelector('style[data-yaffa-shared]');
    const cssText = sharedStyles
      .map(s => (typeof s === 'string' ? s : ''))
      .filter(Boolean)
      .join('\n');
    if (cssText) {
      if (existingFallback) {
        existingFallback.textContent = cssText;
      } else {
        const styleEl = document.createElement('style');
        styleEl.setAttribute('data-yaffa-shared', '');
        styleEl.textContent = cssText;
        root.prepend(styleEl);
      }
    }
  }
}

/**
 * Registers one or more shared stylesheets (`CSSStyleSheet` or CSS strings) to be adopted
 * by all current and future Yaffa Shadow DOM components.
 */
export function registerSharedStyles(...entries: SharedStyleEntry[]): void {
  const normalized = entries.map(e => (typeof e === 'string' ? createStyleSheet(e) : e));
  sharedStyles.push(...normalized);
  for (const root of activeRoots) {
    applySharedStyles(root);
  }
}

/**
 * Unregisters a disconnected component's ShadowRoot so it can be garbage-collected.
 */
export function unregisterSharedStylesRoot(root: ShadowRoot): void {
  activeRoots.delete(root);
}

/**
 * Clears all registered shared stylesheets (primarily useful in unit tests).
 */
export function clearSharedStyles(): void {
  sharedStyles.length = 0;
}
