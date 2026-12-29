import { describe, it, expect, vi } from 'vitest';
import './built-in-directives';
import { Directive } from './directive.decorator';
import { directiveRegistry, registerDirective } from './directive-registry';
import { compileTemplate } from '../../compiler/template-compiler';

describe('@Directive and built-in directives', () => {
  it('supports class-based @Directive lifecycle (onMount, onUpdate, onUnmount)', () => {
    const events: string[] = [];

    @Directive({ name: 'testHighlight' })
    class TestHighlightDirective {
      onMount(el: HTMLElement, color: string) {
        events.push(`mount:${color}`);
        el.dataset.color = color;
      }
      onUpdate(el: HTMLElement, color: string) {
        events.push(`update:${color}`);
        el.dataset.color = color;
      }
      onUnmount(el: HTMLElement) {
        events.push('unmount');
        delete el.dataset.color;
      }
    }
    void TestHighlightDirective;

    const el = document.createElement('div');
    const handle = directiveRegistry.mount('testHighlight', el, 'gold');
    expect(el.dataset.color).toBe('gold');

    handle.update('cyan');
    expect(el.dataset.color).toBe('cyan');

    handle.destroy();
    expect(el.dataset.color).toBeUndefined();
    expect(events).toEqual(['mount:gold', 'update:cyan', 'unmount']);
  });

  it('supports functional directives via registerDirective()', () => {
    const cleanup = vi.fn();
    registerDirective<string>('testBadge', (el, label) => {
      el.dataset.badge = label;
      return cleanup;
    });

    const el = document.createElement('span');
    const handle = directiveRegistry.mount('testBadge', el, 'NEW');
    expect(el.dataset.badge).toBe('NEW');
    handle.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('built-in clickOutside fires only when clicking outside the element', () => {
    const host = document.createElement('div');
    const outside = document.createElement('button');
    document.body.append(host, outside);

    const onOutside = vi.fn();
    const handle = directiveRegistry.mount('clickOutside', host, onOutside);

    host.click();
    expect(onOutside).not.toHaveBeenCalled();

    outside.click();
    expect(onOutside).toHaveBeenCalledTimes(1);

    handle.destroy();
    outside.click();
    expect(onOutside).toHaveBeenCalledTimes(1);

    host.remove();
    outside.remove();
  });

  it('built-in tooltip renders in document.body on mouseenter and cleans up on mouseleave', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    const handle = directiveRegistry.mount('tooltip', btn, 'Hello Tip');
    btn.dispatchEvent(new Event('mouseenter'));
    const tip = document.body.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe('Hello Tip');

    btn.dispatchEvent(new Event('mouseleave'));
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

    handle.destroy();
    btn.remove();
  });

  it('compiles use:<name> directives in templates', () => {
    const { mountCode, updateCode } = compileTemplate(
      '<div use:clickOutside="closeMenu" use:autofocus></div>'
    );
    expect(mountCode).toContain('this.__applyDirective(');
    expect(mountCode).toContain('"clickOutside"');
    expect(mountCode).toContain('"autofocus"');
    expect(updateCode).toContain('.update(ctx.closeMenu)');
  });
});
