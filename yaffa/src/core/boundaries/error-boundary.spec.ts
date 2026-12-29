import { describe, it, expect, vi } from 'vitest';
import { BaseComponent } from '../component/base.component';
import './error-boundary';
import { ErrorBoundary, YaffaErrorBoundaryElement } from './error-boundary';

describe('Error Boundaries (<error-boundary> & @ErrorBoundary)', () => {
  it('<error-boundary> catches descendant mount errors, shows fallback, and supports reset()', () => {
    class BrokenChild extends BaseComponent {
      public __mount() {
        throw new Error('Boom during mount');
      }
      public __update() {}
    }

    const tag = 'yaffa-broken-child-test';
    if (!customElements.get(tag)) {
      customElements.define(tag, BrokenChild);
    }

    const boundary = document.createElement('error-boundary') as YaffaErrorBoundaryElement;
    boundary.fallback = 'Recovered gracefully';
    const onErr = vi.fn();
    boundary.addEventListener('error', onErr);

    const child = document.createElement(tag);
    boundary.appendChild(child);
    document.body.appendChild(boundary);

    expect(boundary.error).toBeInstanceOf(Error);
    expect((boundary.error as Error).message).toBe('Boom during mount');
    expect(onErr).toHaveBeenCalledTimes(1);
    expect(boundary.shadowRoot?.textContent).toContain('Recovered gracefully');

    boundary.reset();
    expect(boundary.error).toBeNull();

    boundary.remove();
  });

  it('@ErrorBoundary() method decorator catches errors from child components', () => {
    const caught = vi.fn();

    class BrokenChild2 extends BaseComponent {
      public __mount() {
        throw new Error('Child crash');
      }
      public __update() {}
    }

    class ParentBoundary extends BaseComponent {
      @ErrorBoundary()
      onChildError(err: unknown) {
        caught(err);
      }
      public __mount() {
        const c = document.createElement('yaffa-broken-child-2');
        this.__root.appendChild(c);
      }
      public __update() {}
    }

    if (!customElements.get('yaffa-broken-child-2')) {
      customElements.define('yaffa-broken-child-2', BrokenChild2);
    }
    if (!customElements.get('yaffa-parent-boundary-test')) {
      customElements.define('yaffa-parent-boundary-test', ParentBoundary);
    }

    const parent = document.createElement('yaffa-parent-boundary-test');
    document.body.appendChild(parent);

    expect(caught).toHaveBeenCalledTimes(1);
    expect((caught.mock.calls[0][0] as Error).message).toBe('Child crash');

    parent.remove();
  });
});
