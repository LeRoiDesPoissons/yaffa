import { describe, it, expect, beforeEach } from 'vitest';
import { BaseComponent } from '../component/base.component';
import { mountDevToolsOverlay } from './devtools-overlay';
import { getRenderStats, resetRenderStats } from './profiler';

describe('In-page DevTools overlay & render profiler', () => {
  beforeEach(() => {
    resetRenderStats();
  });

  it('records render stats and mounts <devtools-overlay> with tabs', () => {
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

    const overlay = mountDevToolsOverlay()!;
    expect(overlay).not.toBeNull();
    overlay.toggle(true);
    expect(overlay.shadowRoot?.textContent).toContain(`<${tag}>`);

    overlay.selectTab('profiler');
    expect(overlay.shadowRoot?.textContent).toContain(`<${tag}>`);

    overlay.remove();
    el.remove();
  });
});
