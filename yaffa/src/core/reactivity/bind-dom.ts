import { effect } from './effect';

/**
 * Directly binds a `Text` node's `nodeValue` to a reactive getter (`ref()` / `derived()`),
 * updating only that text node without triggering a component-wide re-render.
 */
export function bindText(node: Text, getter: () => unknown): () => void {
  return effect(() => {
    const raw = getter();
    const next = raw == null ? '' : String(raw);
    if (node.nodeValue !== next) {
      node.nodeValue = next;
    }
  });
}

/**
 * Directly binds an element attribute to a reactive getter (`ref()` / `derived()`).
 */
export function bindAttr(el: HTMLElement, attr: string, getter: () => unknown): () => void {
  return effect(() => {
    const val = getter();
    if (val === null || val === undefined || val === false) {
      el.removeAttribute(attr);
    } else {
      el.setAttribute(attr, val === true ? '' : String(val));
    }
  });
}

/**
 * Directly binds a DOM property to a reactive getter (`ref()` / `derived()`).
 */
export function bindProp<K extends string>(el: HTMLElement, prop: K, getter: () => unknown): () => void {
  return effect(() => {
    const val = getter();
    const rec = el as unknown as Record<string, unknown>;
    if (rec[prop] !== val) {
      rec[prop] = val;
    }
  });
}
