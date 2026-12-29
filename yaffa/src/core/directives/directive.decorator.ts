import { directiveRegistry } from './directive-registry';
import { DirectiveConstructor, DirectiveMetadata } from './types';

/**
 * Registers a reusable DOM behavior class usable in templates as `use:<name>="expr"`.
 *
 * @example
 * ```ts
 * @Directive({ name: 'highlight' })
 * export class HighlightDirective {
 *   onMount(el: HTMLElement, color: string) {
 *     el.style.backgroundColor = color || 'yellow';
 *   }
 * }
 * ```
 */
export function Directive(metadata: DirectiveMetadata) {
  return function <T extends DirectiveConstructor>(target: T): T {
    directiveRegistry.registerClass(metadata.name, target);
    return target;
  };
}
