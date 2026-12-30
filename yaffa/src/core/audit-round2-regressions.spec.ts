import { describe, it, expect, vi } from 'vitest';
import { ref, derived, effect, toSignal, DIContainer, Injectable } from './index';
import { recordDevToolsRequest, getHistoryState, clearDevToolsHistory } from './devtools/history';
import { refreshAuthInterceptor } from '../http/middleware';
import { matchOpenApiPath } from '../http/schema/openapi-schema';
import { RouterService } from '../router/router-service';
import { createEntityAdapter } from '../store/helpers/create-entity-adapter';
import { Form, FormField, FormArray, Validators } from '../forms';
import { compileTemplate } from '../compiler/template-compiler';
import { transformComponentClass } from '../compiler/class-transformer';
import { extractTemplateSpans } from '../lsp/template-context';

describe('Second-round multi-agent audit regression tests', () => {
  it('refreshAuthInterceptor blocks token refresh and replay on disallowed origins', async () => {
    const refreshSpy = vi.fn().mockResolvedValue('secret-token');
    const retrySpy = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    const interceptor = refreshAuthInterceptor({
      refreshToken: refreshSpy,
      allowedOrigins: ['https://api.trusted.example']
    });

    const res401 = new Response('unauth', { status: 401 });
    const out = await interceptor(
      res401,
      { method: 'GET', url: 'https://evil.example/data' },
      retrySpy
    );
    expect(out).toBe(res401);
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(retrySpy).not.toHaveBeenCalled();
  });

  it('RouterService.buildUrl strips ASCII control chars and blocks javascript: bypasses', () => {
    const router = new RouterService();
    expect(router.buildUrl('\x01javascript:alert(1)' as never)).toBe('#');
    expect(router.buildUrl('java\tscript:alert(1)' as never)).toBe('#');
    expect(router.buildUrl('/tasks', { page: 2 })).toBe('/tasks?page=2');
  });

  it('recordDevToolsRequest redacts sensitive query params in history label', () => {
    clearDevToolsHistory();
    recordDevToolsRequest({
      kind: 'http',
      method: 'GET',
      url: 'https://api.example.com/me?token=supersecret&page=1',
      status: 200
    });
    const { entries } = getHistoryState();
    const last = entries[entries.length - 1];
    expect(last.label).not.toContain('supersecret');
    expect(last.label).toContain('token=[REDACTED]');
  });

  it('createEntityAdapter ignores __proto__ / constructor / prototype IDs', () => {
    const adapter = createEntityAdapter<{ id: string; name: string }>();
    let state = adapter.getInitialState();
    state = adapter.addMany(state, [
      { id: '__proto__', name: 'polluted' },
      { id: '1', name: 'safe' }
    ]);
    expect(state.ids).toEqual(['1']);
    expect(({} as Record<string, unknown>).name).toBeUndefined();
  });

  it('derived() suppresses redundant downstream effect runs when value is unchanged', () => {
    const count = ref(1);
    const isPositive = derived(() => count() > 0);
    let runs = 0;
    const stop = effect(() => {
      isPositive();
      runs++;
    });
    expect(runs).toBe(1);
    count.set(2);
    count.set(3);
    expect(runs).toBe(1);
    count.set(0);
    expect(runs).toBe(2);
    stop();
  });

  it('toSignal() returns a runtime read-only signal without .set or .update', () => {
    let emit: ((v: number) => void) | null = null;
    const sig = toSignal<number, number>(
      null,
      cb => {
        emit = cb;
        return () => {};
      },
      { initialValue: 0 }
    );
    expect((sig as unknown as Record<string, unknown>).set).toBeUndefined();
    expect((sig as unknown as Record<string, unknown>).update).toBeUndefined();
    emit!(42);
    expect(sig()).toBe(42);
    expect(sig.peek()).toBe(42);
    sig.dispose();
  });

  it('extractTemplateSpans handles 1-2 char interpolations like {{x}} and {{id}}', () => {
    const spans = extractTemplateSpans('<span>{{x}}</span><b>{{id}}</b>');
    expect(spans.expressions.map(e => e.expr)).toEqual(['x', 'id']);
  });

  it('template compiler handles inline whitespace between *if/*else and *for/*empty and lazy *if branches', () => {
    const ifElse = compileTemplate('<span *if="ok">Yes</span> <span *else>No</span>');
    expect(ifElse.mountCode).toContain('*if-chain');
    expect(ifElse.updateCode).toContain('else');

    const forEmpty = compileTemplate('<li *for="x of items">{{x}}</li> <li *empty>None</li>');
    expect(forEmpty.mountCode).toContain('*empty');
    expect(forEmpty.updateCode).toContain('Array.from');

    expect(() =>
      compileTemplate('<li *for="x of items" *if="ok">{{x}}</li> <li *empty>None</li>')
    ).toThrow(/Cannot use \*for and \*if/);
  });

  it('class transformer preserves positional DI indices when non-DI params precede DI params', () => {
    const res = transformComponentClass(`
      @Injectable()
      export class MySvc {
        constructor(label: string, http: HttpClient) {}
      }
    `);
    expect(res.code).toContain('static __inject = [undefined, HttpClient]');

    @Injectable()
    class Dep {
      val = 99;
    }
    class Consumer {
      static __inject = [undefined, Dep];
      constructor(public label: string | undefined, public dep: Dep) {}
    }
    const container = new DIContainer();
    container.registerProvider(Dep);
    const inst = container.resolve(Consumer);
    expect(inst.label).toBeUndefined();
    expect(inst.dep.val).toBe(99);
  });

  it('Form.patchValue updates nested FormArray and Validators includes requiredTrue/min/max', () => {
    const arr = new FormArray([new FormField('a'), new FormField('b')]);
    const form = new Form({ tags: arr });
    form.patchValue({ tags: ['x', 'y'] });
    expect(form.value).toEqual({ tags: ['x', 'y'] });

    expect(Validators.requiredTrue(false)).toEqual({ requiredTrue: true });
    expect(Validators.requiredTrue(true)).toBeNull();
    expect(Validators.min(5)(3)).toEqual({ min: { min: 5, actual: 3 } });
    expect(Validators.min(5)(5)).toBeNull();
    expect(Validators.max(10)(12)).toEqual({ max: { max: 10, actual: 12 } });
    expect(Validators.max(10)(10)).toBeNull();
  });

  it('matchOpenApiPath prefers static routes over parameterized routes regardless of order', () => {
    const paths = {
      '/users/{id}': { get: { responses: {} } },
      '/users/me': { get: { responses: {} } }
    };
    const match = matchOpenApiPath('/users/me', paths);
    expect(match?.pattern).toBe('/users/me');
  });
});
