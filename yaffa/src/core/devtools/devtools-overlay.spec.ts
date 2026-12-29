import { describe, it, expect, beforeEach } from 'vitest';
import { BaseComponent } from '../component/base.component';
import { Store } from '../../store/store';
import { mountDevToolsOverlay } from './devtools-overlay';
import {
  clearDevToolsHistory,
  getHistoryState,
  recordDevToolsRequest,
  stepHistoryBack,
  stepHistoryForward,
} from './history';
import { getRenderStats, resetRenderStats } from './profiler';

describe('In-page DevTools overlay, configuration, & time-travel history', () => {
  beforeEach(() => {
    resetRenderStats();
    clearDevToolsHistory();
    document.body.querySelector('devtools-overlay')?.remove();
  });

  it('never mounts in production even when enabled is true', () => {
    const overlay = mountDevToolsOverlay({ enabled: true, isProduction: true });
    expect(overlay).toBeNull();
    expect(document.body.querySelector('devtools-overlay')).toBeNull();
  });

  it('respects enabled: false in development and removes any existing overlay', () => {
    const mounted = mountDevToolsOverlay({ enabled: true, isProduction: false });
    expect(mounted).not.toBeNull();
    expect(document.body.querySelector('devtools-overlay')).not.toBeNull();

    const disabled = mountDevToolsOverlay({ enabled: false, isProduction: false });
    expect(disabled).toBeNull();
    expect(document.body.querySelector('devtools-overlay')).toBeNull();
  });

  it('loads only the configured DevTools modules', () => {
    const overlay = mountDevToolsOverlay({
      enabled: true,
      isProduction: false,
      modules: ['components', 'state', 'requests'],
    })!;
    expect(overlay.getEnabledModules()).toEqual(['components', 'state', 'requests']);

    const tabNames = Array.from(overlay.shadowRoot!.querySelectorAll<HTMLButtonElement>('.tab')).map(
      b => b.dataset.tab
    );
    expect(tabNames).toEqual(['components', 'state', 'requests']);

    overlay.remove();
  });

  it('records store state & requests history and supports backward/forward time-travel', () => {
    type CounterState = { count: number };
    const store = new Store<CounterState, { type: 'INC' | 'DEC' }>(
      (state, action) => {
        if (action.type === 'INC') return { count: state.count + 1 };
        if (action.type === 'DEC') return { count: state.count - 1 };
        return state;
      },
      { count: 0 }
    );

    store.dispatch({ type: 'INC' });
    store.dispatch({ type: 'INC' });
    recordDevToolsRequest({
      kind: 'http',
      method: 'GET',
      url: '/api/tasks',
      status: 200,
      durationMs: 12,
      ok: true,
    });

    expect(store.getState().count).toBe(2);
    expect(getHistoryState().entries.map(e => e.label)).toEqual([
      '@@INIT',
      'INC',
      'INC',
      'GET /api/tasks (200)',
    ]);

    // Step backward past request -> INC(2) -> INC(1) -> @@INIT(0)
    stepHistoryBack(); // cursor at INC(2)
    expect(store.getState().count).toBe(2);
    stepHistoryBack(); // cursor at INC(1)
    expect(store.getState().count).toBe(1);
    stepHistoryBack(); // cursor at @@INIT(0)
    expect(store.getState().count).toBe(0);

    // Step forward -> INC(1) -> INC(2)
    stepHistoryForward();
    expect(store.getState().count).toBe(1);
    stepHistoryForward();
    expect(store.getState().count).toBe(2);

    const overlay = mountDevToolsOverlay({ enabled: true, isProduction: false })!;
    overlay.toggle(true);
    overlay.selectTab('state');
    expect(overlay.shadowRoot?.textContent).toContain('INC');

    overlay.selectTab('requests');
    expect(overlay.shadowRoot?.textContent).toContain('/api/tasks');
    overlay.remove();
  });

  it('records render stats and mounts <devtools-overlay> with all tabs by default', () => {
    class ProfiledEl extends BaseComponent {
      public label = 'hello';
      public __mount() {}
      public __update() {}
    }

    const tag = 'yaffa-profiled-el';
    if (!customElements.get(tag)) customElements.define(tag, ProfiledEl);

    const el = document.createElement(tag) as ProfiledEl;
    document.body.appendChild(el);

    const stats = getRenderStats();
    expect(stats.some(s => s.tag === tag && s.renders >= 1)).toBe(true);

    const overlay = mountDevToolsOverlay({ enabled: true, isProduction: false })!;
    expect(overlay).not.toBeNull();
    overlay.toggle(true);
    expect(overlay.shadowRoot?.textContent).toContain(`<${tag}>`);

    overlay.selectTab('profiler');
    expect(overlay.shadowRoot?.textContent).toContain(`<${tag}>`);

    overlay.remove();
    el.remove();
  });
});
