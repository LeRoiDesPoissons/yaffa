export type SharedStyleEntry = CSSStyleSheet | string;

const sharedStyles: SharedStyleEntry[] = [];
const activeRoots = new Set<WeakRef<ShadowRoot>>();
const rootRefs = new WeakMap<ShadowRoot, WeakRef<ShadowRoot>>();

function supportsAdoptedStyleSheets(root: ShadowRoot): boolean {
  return (
    typeof CSSStyleSheet !== 'undefined' &&
    typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
    'adoptedStyleSheets' in root
  );
}

function serializeSheet(entry: SharedStyleEntry): string {
  if (typeof entry === 'string') return entry;
  try {
    return Array.from(entry.cssRules || [])
      .map(r => r.cssText)
      .join('\n');
  } catch {
    return '';
  }
}

/**
 * Creates a constructable `CSSStyleSheet` from CSS text, falling back to the raw CSS string
 * in environments without Constructable Stylesheets support.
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
 * (or a deduplicated `<style data-yaffa-shared>` fallback), prepended before component-scoped styles.
 */
export function applySharedStyles(root: ShadowRoot): void {
  if (!rootRefs.has(root)) {
    const ref = new WeakRef(root);
    rootRefs.set(root, ref);
    activeRoots.add(ref);
  }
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
    const existing = Array.from(root.adoptedStyleSheets || []).filter(s => !sheets.includes(s));
    root.adoptedStyleSheets = [...sheets, ...existing];
  } else if (typeof document !== 'undefined') {
    const existingFallback = root.querySelector('style[data-yaffa-shared]');
    const cssText = sharedStyles.map(serializeSheet).filter(Boolean).join('\n');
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
  for (const ref of Array.from(activeRoots)) {
    const root = ref.deref();
    if (!root) {
      activeRoots.delete(ref);
      continue;
    }
    applySharedStyles(root);
  }
}

/**
 * Unregisters a disconnected component's ShadowRoot so it can be garbage-collected.
 */
export function unregisterSharedStylesRoot(root: ShadowRoot): void {
  const ref = rootRefs.get(root);
  if (ref) {
    activeRoots.delete(ref);
    rootRefs.delete(root);
  }
}

/**
 * Clears all registered shared stylesheets and removes them from live roots.
 */
export function clearSharedStyles(): void {
  const removedSheets = new Set(sharedStyles.filter((s): s is CSSStyleSheet => typeof s !== 'string'));
  sharedStyles.length = 0;
  for (const ref of Array.from(activeRoots)) {
    const root = ref.deref();
    if (!root) {
      activeRoots.delete(ref);
      continue;
    }
    if (supportsAdoptedStyleSheets(root)) {
      root.adoptedStyleSheets = Array.from(root.adoptedStyleSheets || []).filter(
        s => !removedSheets.has(s)
      );
    } else {
      root.querySelector('style[data-yaffa-shared]')?.remove();
    }
  }
}
