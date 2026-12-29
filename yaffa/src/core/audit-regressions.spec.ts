import { describe, it, expect, vi, afterEach } from 'vitest';
import { transformComponentClass } from '../compiler/class-transformer';
import { compileExpression } from '../compiler/expression-compiler';
import { compileTemplate } from '../compiler/template-compiler';
import { pipeRegistry } from './pipes/pipe-registry';
import { setLocale } from './i18n/i18n';
import { effect } from './reactivity/effect';
import { __reconcileList } from './component/reconciler';
import { FormField } from '../forms/form-field';
import { Router, RouterOutlet } from '../router';
import './overlay/yaffa-modal';
import type { YaffaModalElement } from './overlay/yaffa-modal';
import { BaseComponent } from './component/base.component';
import { directiveRegistry } from './directives';

describe('Framework audit regression tests', () => {
  afterEach(() => {
    setLocale('en-US');
    Router.reset();
  });

  it('preserves @Component({ providers }) as static __providers and injects via this.inject()', () => {
    const src = `
      @Component({ selector: 'app-box', templateUrl: './box.html', providers: [BoxService] })
      export class BoxComponent {
        constructor(private svc: BoxService) {}
      }
    `;
    const res = transformComponentClass(src, 'box.component.ts');
    expect(res.code).toContain('static __providers = [BoxService]');
    expect(res.code).toContain('this.inject(BoxService)');
  });

  it('compiles inline template assignments (showModal = true, count += 1) with ctx.', () => {
    expect(compileExpression('showModal = true')).toBe('ctx.showModal = true');
    expect(compileExpression('count += 1')).toBe('ctx.count += 1');
    expect(compileExpression('count++')).toBe('ctx.count++');
  });

  it('currency and date pipes reactively follow setLocale()', () => {
    const outputs: string[] = [];
    const stop = effect(() => {
      outputs.push(String(pipeRegistry.transform('currency', 1000, 'EUR')));
    });
    expect(outputs).toHaveLength(1);
    setLocale('de-DE');
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).not.toBe(outputs[1]);
    stop();
  });

  it('runs per-row cleanup() when *for removes stale keyed entries', () => {
    const pools = new Map();
    const parent = document.createElement('div');
    const anchor = document.createComment('*for');
    parent.appendChild(anchor);
    const cleaned: number[] = [];

    const createRow = (item: number) => ({
      el: document.createElement('span'),
      update: () => {},
      cleanup: () => cleaned.push(item)
    });

    __reconcileList(pools, 'p1', anchor, [1, 2, 3], x => x, createRow);
    expect(cleaned).toEqual([]);

    __reconcileList(pools, 'p1', anchor, [1, 3], x => x, createRow);
    expect(cleaned).toEqual([2]);
  });

  it('*defer lazily instantiates deferred elements in updateCode instead of mountCode', () => {
    const { mountCode, updateCode } = compileTemplate('<heavy-chart *defer="viewport"></heavy-chart>');
    expect(mountCode).not.toContain('createElement("heavy-chart")');
    expect(updateCode).toContain('createElement("heavy-chart")');
  });

  it('FormField.validateAsync clears pending on rejection or abort without hanging', async () => {
    const errField = new FormField('x', [], [
      async () => {
        throw new Error('Server 500');
      }
    ]);
    const ok = await errField.validateAsync();
    expect(ok).toBe(false);
    expect(errField.pending).toBe(false);
    expect(errField.errors?.asyncError).toBe('Server 500');

    const abortField = new FormField('y', [], [
      async (_v, { signal }) =>
        new Promise((_res, rej) => {
          signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')));
        })
    ]);
    const p = abortField.validateAsync();
    abortField.reset();
    await p;
    expect(abortField.pending).toBe(false);
  });

  it('Router renders loadingComponent during async resolve and errorComponent on failure', async () => {
    if (!customElements.get('router-outlet')) {
      customElements.define('router-outlet', RouterOutlet);
    }
    const outlet = document.createElement('router-outlet');
    document.body.appendChild(outlet);

    let rejectResolver!: (e: Error) => void;
    Router.registerRoutes([
      {
        path: '/fail',
        component: 'div',
        loadingComponent: 'span',
        errorComponent: 'article',
        resolve: {
          data: () => new Promise((_r, rej) => { rejectResolver = rej; })
        }
      }
    ]);

    const navPromise = Router.navigate('/fail');
    await Promise.resolve();
    expect(Router.loading).toBe(true);
    expect(outlet.firstElementChild?.tagName.toLowerCase()).toBe('span');

    rejectResolver(new Error('Resolver failed'));
    await navPromise;

    expect(Router.loading).toBe(false);
    expect((Router.error as Error)?.message).toBe('Resolver failed');
    expect(outlet.firstElementChild?.tagName.toLowerCase()).toBe('article');
    expect(((outlet.firstElementChild as unknown as { error?: Error })?.error)?.message).toBe('Resolver failed');

    outlet.remove();
  });

  it('<modal-dialog> syncs dynamic .title property updates to the portal header', () => {
    const modal = document.createElement('modal-dialog') as YaffaModalElement;
    modal.title = 'First Title';
    modal.open = true;
    document.body.appendChild(modal);

    const headerTitle = () => document.body.querySelector('[data-yaffa-modal-title]')?.textContent;
    expect(headerTitle()).toBe('First Title');

    modal.title = 'Updated Title';
    expect(headerTitle()).toBe('Updated Title');

    modal.remove();
  });

  it('BaseComponent cleanly remounts when disconnected and reconnected while preserving state', () => {
    let mountCount = 0;
    class ReconnectEl extends BaseComponent {
      public count = 42;
      public __mount() {
        mountCount++;
        const span = document.createElement('span');
        span.textContent = String(this.count);
        this.__root.appendChild(span);
      }
      public __update() {}
    }

    const tag = 'yaffa-reconnect-test-el';
    if (!customElements.get(tag)) customElements.define(tag, ReconnectEl);

    const el = document.createElement(tag) as ReconnectEl;
    document.body.appendChild(el);
    expect(mountCount).toBe(1);
    expect(el.shadowRoot?.textContent).toBe('42');

    el.remove();
    document.body.appendChild(el);
    expect(mountCount).toBe(2);
    expect(el.count).toBe(42);
    expect(el.shadowRoot?.textContent).toBe('42');
    el.remove();
  });

  it('use:clickOutside does not fire when element is disconnected', () => {
    const host = document.createElement('div');
    const outside = document.createElement('button');
    document.body.appendChild(outside);

    const onOutside = vi.fn();
    const handle = directiveRegistry.mount('clickOutside', host, onOutside);

    outside.click();
    expect(onOutside).not.toHaveBeenCalled();

    handle.destroy();
    outside.remove();
  });
});
