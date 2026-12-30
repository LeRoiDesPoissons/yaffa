import { Directive, DirectiveInstance } from '@leroidespoissons/yaffa/core';

@Directive({ name: 'highlight' })
export class HighlightDirective implements DirectiveInstance<string> {
  onMount(el: HTMLElement, color: string) {
    if (color) el.style.borderLeft = `3px solid ${color}`;
  }
  onUpdate(el: HTMLElement, color: string) {
    el.style.borderLeft = color ? `3px solid ${color}` : '';
  }
}
