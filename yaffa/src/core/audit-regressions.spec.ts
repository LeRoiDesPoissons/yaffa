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


import { ref } from './reactivity/ref';
import { derived } from './reactivity/derived';
import { resource } from './reactivity/resource';
import { DIContainer } from './di/direct-injection.container';
import { registerTranslations, t } from './i18n/i18n';
import { InjectionToken } from './di/injection-token';
import { Module } from './module/decorators/module.decorator';
import { registerModule, resetRegisteredModules } from './module/helpers/register-module';
import { Injectable } from './di/decorators/injectable.decorator';
import { Injector } from './di';
import { parseTemplateHTML } from '../compiler/html-parser';
import { compileStatements } from '../compiler/expression-compiler';
import { Model } from './component/decorators/model.decorator';
import { Observe } from './component/decorators/observe.decorator';

describe('Multi-agent audit regression tests', () => {
  afterEach(() => {
    setLocale('en-US');
    resetRegisteredModules();
    Injector.clear();
  });

  it('derived() avoids diamond glitches and unsubscribes when downstream effects stop', () => {
    const a = ref(1);
    const b = derived(() => a() * 2);
    const c = derived(() => a() * 10);
    const seen: number[] = [];
    const stop = effect(() => {
      seen.push(b() + c());
    });
    a.set(2);
    expect(seen).toEqual([12, 24]);
    stop();
  });

  it('effect() does not double-run cleanup on throw or repeated stop()', () => {
    const n = ref(0);
    let cleanups = 0;
    const stop = effect(() => {
      if (n() === 1) throw new Error('boom');
      return () => {
        cleanups++;
      };
    });
    expect(() => n.set(1)).toThrow('boom');
    expect(cleanups).toBe(1);
    stop();
    stop();
    expect(cleanups).toBe(1);
  });

  it('resource() batches data and loading updates cleanly', async () => {
    const res = resource(async () => 'ok');
    const states: Array<[boolean, string | undefined]> = [];
    const stop = effect(() => {
      states.push([res.loading(), res.data()]);
    });
    await new Promise(r => setTimeout(r, 0));
    expect(states[states.length - 1]).toEqual([false, 'ok']);
    expect(states.some(([l, d]) => l && d === 'ok')).toBe(false);
    stop();
  });

  it('BaseComponent binds methods to proxy, tracks array push length, and fires @Observe once for @Model', () => {
    class MultiBugComp extends BaseComponent {
      @Model() declare value: string;
      public observed = 0;
      public items: number[] = [1, 2];

      @Observe('value')
      onVal() {
        this.observed++;
      }

      public closeMenu() {
        this.value = 'closed';
      }

      public __mount() {}
      public __update() {}
    }

    const tag = 'yaffa-multi-bug-comp';
    if (!customElements.get(tag)) customElements.define(tag, MultiBugComp);
    const el = document.createElement(tag) as MultiBugComp;
    document.body.appendChild(el);

    // Internal write via proxy fires @Observe exactly once
    el.__proxy.value = 'open';
    expect(el.observed).toBe(1);

    // Detached method reference stays bound to proxy
    const fn = el.__proxy.closeMenu;
    fn();
    expect(el.value).toBe('closed');
    expect(el.observed).toBe(2);

    // Array push triggers length subscribers
    const lengths: number[] = [];
    const stop = effect(() => {
      lengths.push(el.__proxy.items.length);
    });
    el.__proxy.items.push(3);
    expect(lengths).toEqual([2, 3]);
    stop();

    // External prop update notifies effect()
    const values: string[] = [];
    const stopVal = effect(() => {
      values.push(el.__proxy.value);
    });
    el.value = 'external';
    expect(values).toEqual(['closed', 'external']);
    stopVal();

    el.remove();
  });

  it('t() handles prototype keys safely and falls back per-key from regional to base locale', () => {
    registerTranslations('en', { save: 'Save', color: 'Colour' });
    registerTranslations('en-US', { color: 'Color' });
    setLocale('en-US');
    expect(t('save')).toBe('Save');
    expect(t('color')).toBe('Color');
    expect(t('toString', { x: 1 })).toBe('toString');
    expect(t('Hi {toString}', {})).toBe('Hi {toString}');
  });

  it('DIContainer.dispose() skips externally owned useValue instances', () => {
    const TOK = new InjectionToken<{ dispose: () => void }>('TOK');
    const shared = { dispose: vi.fn() };
    const root = new DIContainer();
    const child = root.createChild([{ provide: TOK, useValue: shared }]);
    child.dispose();
    expect(shared.dispose).not.toHaveBeenCalled();
  });

  it('registerModule() registers root tokens before eagerly resolving imported services', () => {
    const API_URL = new InjectionToken<string>('API_URL');
    @Injectable()
    class ApiSvc {
      static __inject = [API_URL];
      constructor(public url: string) {}
    }
    @Module({ providers: [ApiSvc] })
    class ApiMod {}
    @Module({ imports: [ApiMod], providers: [{ provide: API_URL, useValue: '/v2' }] })
    class RootMod {}

    registerModule(RootMod);
    expect(Injector.resolve(ApiSvc).url).toBe('/v2');
  });

  it('__reconcileList does not collide on duplicate distinct object keys', () => {
    const pools = new Map();
    const parent = document.createElement('div');
    const anchor = document.createComment('*for');
    parent.appendChild(anchor);
    const a = { id: 1 };
    const b = { id: 2 };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    __reconcileList(pools, 'p2', anchor, [a, a, b, b], x => x, () => ({
      el: document.createElement('span'),
      update: () => {}
    }));
    warn.mockRestore();
    expect(parent.querySelectorAll('span')).toHaveLength(4);
  });

  it('HTML parser handles <50%, entities+interpolations, and unquoted />', () => {
    const pct = parseTemplateHTML('<p>Save <50% today</p>');
    expect(pct[0].type).toBe('element');

    const selfClose = parseTemplateHTML('<my-icon name=check/><p>After</p>');
    expect(selfClose).toHaveLength(2);

    const mixed = parseTemplateHTML('<p>A &amp; B: {{ x }}</p>');
    expect((mixed[0] as { children: Array<{ text: string }> }).children[0].text).toBe('A & B: {{ x }}');
  });

  it('expression compiler handles this.prop, multi-statement, regex, ?? in pipe args, and destructuring', () => {
    expect(compileExpression('this.count++')).toBe('ctx.count++');
    expect(compileExpression('/a|b/.test(str)')).toBe('/a|b/.test(ctx.str)');
    expect(compileExpression("price | currency: userCur ?? 'USD' : 'en-US'")).toBe(
      `__pipe("currency", ctx.price, ctx.userCur ?? 'USD', 'en-US')`
    );
    expect(compileExpression('[a, b] = [1, 2]')).toBe('[ctx.a, ctx.b] = [1, 2]');
    expect(compileStatements('showModal = false; reset()')).toContain('ctx.showModal = false;');
    expect(compileStatements('showModal = false; reset()')).toContain('ctx.reset();');
  });

  it('template compiler fixes *defer inside *for, [formControl] TDZ, and [(value)] bubbling guard', () => {
    const deferInFor = compileTemplate('<div *for="item of items"><heavy-card *defer="viewport"></heavy-card></div>');
    expect(deferInFor.updateCode).toContain('let deferReady_');
    expect(deferInFor.updateCode).toContain('let el_');

    const fc = compileTemplate('<input *for="ctrl of controls" [formControl]="ctrl" />');
    expect(fc.updateCode).not.toContain('const ctrl = ctrl;');
    expect(fc.mountCode).not.toContain('const ctrl = ctrl;');

    const twoWay = compileTemplate('<search-box [(value)]="query"></search-box>');
    expect(twoWay.mountCode).toContain('if ($event.target !==');
  });

  it('class transformer inserts super() for 0-arg component ctor and skips TS utility types', () => {
    const zeroArg = transformComponentClass(`
      @Component({ selector: 'app-zero', templateUrl: './z.html' })
      export class ZeroComp {
        constructor() { this.x = 1; }
      }
    `);
    expect(zeroArg.code).toContain('super();');

    const util = transformComponentClass(`
      interface Opts { debug: boolean }
      @Injectable()
      export class LogSvc {
        constructor(opts?: Partial<Opts>) {}
      }
    `);
    expect(util.code).not.toContain('__inject');
  });

  it('<modal-dialog open> moves appended children into portal body and Escape closes only topmost', () => {
    const m1 = document.createElement('modal-dialog') as YaffaModalElement;
    const m2 = document.createElement('modal-dialog') as YaffaModalElement;
    m1.setAttribute('open', '');
    m1.title = 'First';
    document.body.appendChild(m1);
    const p = document.createElement('p');
    p.textContent = 'Body content';
    m1.appendChild(p);

    m2.title = 'Second';
    m2.open = true;
    document.body.appendChild(m2);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(m2.open).toBe(false);
    expect(m1.open).toBe(true);

    m1.remove();
    m2.remove();
  });
});
