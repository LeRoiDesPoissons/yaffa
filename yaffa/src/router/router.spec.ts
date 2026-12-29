import { describe, it, expect, beforeEach, vi } from 'vitest';
import { effect } from '../core/reactivity';
import { CurrentNavigation, Router, RouterLink, parseQueryParams } from './index';

describe('Router query params, RouterLink & CurrentNavigation', () => {
  beforeEach(() => {
    Router.reset();
    window.history.replaceState({}, '', '/');
  });

  it('supports query params and mergeQuery in Router.navigate()', async () => {
    Router.registerRoutes([{ path: '/tasks' }]);

    await Router.navigate('/tasks', { query: { filter: 'active', page: 2 } });
    expect(window.location.pathname + window.location.search).toBe('/tasks?filter=active&page=2');
    expect(Router.current.query).toEqual({ filter: 'active', page: '2' });

    await Router.navigate('/tasks', { query: { page: 3, filter: null }, mergeQuery: true });
    expect(window.location.pathname + window.location.search).toBe('/tasks?page=3');
    expect(Router.current.query).toEqual({ page: '3' });
  });

  it('reactively updates CurrentNavigation consumers without @Prop()', async () => {
    Router.registerRoutes([{ path: '/tasks/:id' }]);
    const nav = new CurrentNavigation();
    const seen: Array<string | undefined> = [];

    const stop = effect(() => {
      seen.push(`${nav.getParam('id') ?? ''}:${nav.getQuery('tab') ?? ''}`);
    });

    await Router.navigate('/tasks/42', { query: { tab: 'details' } });
    await Router.navigate('/tasks/42', { query: { tab: 'comments' } });
    stop();

    expect(seen).toEqual([':', '42:details', '42:comments']);
  });

  it('builds href and navigates with [query] on <router-link>', async () => {
    Router.registerRoutes([{ path: '/tasks' }]);
    const link = document.createElement('router-link') as RouterLink;
    link.to = '/tasks';
    link.query = { filter: 'completed', limit: 5 };
    document.body.appendChild(link);

    const anchor = link.shadowRoot!.querySelector('a')!;
    expect(anchor.getAttribute('href')).toBe('/tasks?filter=completed&limit=5');

    anchor.click();
    await new Promise(r => setTimeout(r, 0));

    expect(window.location.pathname + window.location.search).toBe('/tasks?filter=completed&limit=5');
    expect(Router.current.query).toEqual({ filter: 'completed', limit: '5' });

    link.remove();
  });

  it('handles malformed percent-encoding without throwing and ignores cross-origin URLs', async () => {
    Router.registerRoutes([{ path: '/tasks/:id' }]);

    await Router.navigate('/tasks/%E0%A4%A');
    expect(Router.current.params.id).toBe('%E0%A4%A');

    await Router.navigate('https://evil.example.com/tasks/99');
    expect(Router.current.params.id).toBe('%E0%A4%A');
  });

  it('parses typed query schemas and prefetches lazy route components', async () => {
    const parsed = parseQueryParams(
      { page: '3', active: 'true', filter: 'done' },
      {
        page: { type: 'number', default: 1 },
        active: { type: 'boolean', default: false },
        filter: { type: 'string', default: 'all' },
        missing: { type: 'number', default: 10 }
      }
    );
    expect(parsed).toEqual({ page: 3, active: true, filter: 'done', missing: 10 });

    const loader = vi.fn().mockResolvedValue('lazy-analytics-el');
    Router.registerRoutes([{ path: '/lazy-analytics', loadComponent: loader }]);
    await Router.prefetch('/lazy-analytics');
    await Router.prefetch('/lazy-analytics');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('handles root prefix children, componentless guards, canDeactivate redirect, and cross-origin with query', async () => {
    const rootGuard = vi.fn().mockReturnValue(false);
    Router.registerRoutes([
      {
        path: '/',
        children: [
          { path: 'secret', canActivate: rootGuard, component: 'div' },
          { path: 'users', component: 'span' }
        ]
      }
    ]);
    await Router.navigate('/secret');
    expect(rootGuard).toHaveBeenCalledTimes(1);
    expect(Router.current.path).not.toBe('/secret');

    await Router.navigate('/users');
    expect(Router.current.path).toBe('/users');

    // Cross-origin with query must be rejected
    await Router.navigate('https://evil.example.com/users', { query: { a: 1 } });
    expect(Router.current.path).toBe('/users');

    // parseQueryParams rejects whitespace-only numbers and honors boolean default on invalid values
    const q = parseQueryParams(
      { page: '   ', flag: 'maybe' },
      { page: { type: 'number', default: 1 }, flag: { type: 'boolean', default: true } }
    );
    expect(q).toEqual({ page: 1, flag: true });

    // canDeactivate returning redirect string does not recurse infinitely
    Router.reset();
    Router.registerRoutes([
      { path: '/edit', component: 'div', canDeactivate: () => '/confirm' },
      { path: '/confirm', component: 'div' },
      { path: '/home', component: 'div' }
    ]);
    await Router.navigate('/edit');
    await Router.navigate('/home');
    expect(Router.current.path).toBe('/confirm');
  });
});
