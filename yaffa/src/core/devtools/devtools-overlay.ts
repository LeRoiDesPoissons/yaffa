import { hmrRegistry } from '../component/hmr';
import { Injector } from '../di';
import { getRenderStats, resetRenderStats } from './profiler';

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

type DevToolsTab = 'components' | 'routes' | 'di' | 'profiler';

/**
 * Self-contained in-page DevTools overlay (`<devtools-overlay>`) powered by `window.__YAFFA__`.
 * Provides a live component tree & state editor, route inspector, DI graph, and render profiler.
 */
export class YaffaDevToolsOverlayElement extends SafeHTMLElement {
  private root?: ShadowRoot;
  private isOpen = false;
  private activeTab: DevToolsTab = 'components';
  private panelEl?: HTMLDivElement;
  private bodyEl?: HTMLDivElement;

  constructor() {
    super();
    if (typeof document !== 'undefined') {
      this.root = this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        :host { position: fixed; bottom: 14px; right: 14px; z-index: 99999; font-family: system-ui, -apple-system, sans-serif; font-size: 12px; color: #e2e8f0; }
        .toggle { background: #0f172a; color: #38bdf8; border: 1px solid #334155; border-radius: 999px; padding: 6px 12px; cursor: pointer; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,0.3); }
        .panel { display: none; width: 420px; max-height: 460px; background: #0f172a; border: 1px solid #334155; border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,0.45); overflow: hidden; margin-bottom: 8px; flex-direction: column; }
        .panel.open { display: flex; }
        .tabs { display: flex; border-bottom: 1px solid #1e293b; background: #1e293b; }
        .tab { flex: 1; padding: 8px 6px; background: none; border: none; color: #94a3b8; cursor: pointer; font-size: 12px; font-weight: 600; }
        .tab.active { color: #38bdf8; border-bottom: 2px solid #38bdf8; }
        .body { padding: 10px 12px; overflow: auto; max-height: 390px; }
        .row { padding: 6px 8px; border-bottom: 1px solid #1e293b; }
        .tag { color: #38bdf8; font-weight: 600; font-family: monospace; }
        .prop { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
        .prop input { background: #1e293b; color: #f8fafc; border: 1px solid #334155; border-radius: 4px; padding: 2px 6px; font-size: 11px; flex: 1; }
        .btn { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 4px; padding: 3px 8px; cursor: pointer; font-size: 11px; }
        pre { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; font-size: 11px; color: #cbd5e1; }
      `;

      const panel = document.createElement('div');
      panel.className = 'panel';
      this.panelEl = panel;

      const tabs = document.createElement('div');
      tabs.className = 'tabs';
      (['components', 'routes', 'di', 'profiler'] as DevToolsTab[]).forEach(tab => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tab';
        btn.dataset.tab = tab;
        btn.textContent = tab[0].toUpperCase() + tab.slice(1);
        btn.addEventListener('click', () => {
          this.activeTab = tab;
          this.render();
        });
        tabs.appendChild(btn);
      });

      const body = document.createElement('div');
      body.className = 'body';
      this.bodyEl = body;

      panel.append(tabs, body);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'toggle';
      toggle.textContent = 'Yaffa DevTools';
      toggle.addEventListener('click', () => this.toggle());

      this.root.append(style, panel, toggle);
    }
  }

  public toggle(force?: boolean): void {
    this.isOpen = force !== undefined ? force : !this.isOpen;
    this.panelEl?.classList.toggle('open', this.isOpen);
    if (this.isOpen) this.render();
  }

  public selectTab(tab: DevToolsTab): void {
    this.activeTab = tab;
    this.render();
  }

  public render(): void {
    if (!this.root || !this.bodyEl) return;
    this.root.querySelectorAll<HTMLButtonElement>('.tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === this.activeTab);
    });

    this.bodyEl.innerHTML = '';

    if (this.activeTab === 'components') {
      if (hmrRegistry.size === 0) {
        this.bodyEl.textContent = 'No mounted Yaffa components.';
        return;
      }
      for (const [tag, set] of hmrRegistry.entries()) {
        for (const inst of set) {
          const row = document.createElement('div');
          row.className = 'row';
          const title = document.createElement('div');
          title.className = 'tag';
          title.textContent = `<${tag}>`;
          row.appendChild(title);

          const proxy = inst.__proxy as unknown as Record<string, unknown>;
          for (const key of Object.keys(inst)) {
            if (key.startsWith('_')) continue;
            const val = proxy[key];
            if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
              const propRow = document.createElement('div');
              propRow.className = 'prop';
              const lbl = document.createElement('span');
              lbl.textContent = `${key}:`;
              const input = document.createElement('input');
              input.value = String(val);
              input.addEventListener('change', () => {
                if (typeof val === 'number') proxy[key] = Number(input.value);
                else if (typeof val === 'boolean') proxy[key] = input.value === 'true';
                else proxy[key] = input.value;
              });
              propRow.append(lbl, input);
              row.appendChild(propRow);
            }
          }
          this.bodyEl.appendChild(row);
        }
      }
      return;
    }

    if (this.activeTab === 'routes') {
      const pre = document.createElement('pre');
      const loc = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
      pre.textContent = JSON.stringify({ url: loc }, null, 2);
      this.bodyEl.appendChild(pre);
      return;
    }

    if (this.activeTab === 'di') {
      const internal = Injector as unknown as {
        providers?: Map<unknown, unknown>;
        instances?: Map<unknown, unknown>;
      };
      const names = Array.from(internal.providers?.keys() ?? []).map(k =>
        typeof k === 'function' ? k.name : String(k)
      );
      const pre = document.createElement('pre');
      pre.textContent =
        names.length > 0 ? `Registered providers (${names.length}):\n- ${names.join('\n- ')}` : 'No providers registered.';
      this.bodyEl.appendChild(pre);
      return;
    }

    if (this.activeTab === 'profiler') {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn';
      resetBtn.textContent = 'Reset Stats';
      resetBtn.addEventListener('click', () => {
        resetRenderStats();
        this.render();
      });
      this.bodyEl.appendChild(resetBtn);

      const stats = getRenderStats();
      if (stats.length === 0) {
        const empty = document.createElement('pre');
        empty.textContent = 'No renders recorded yet.';
        this.bodyEl.appendChild(empty);
        return;
      }
      for (const s of stats) {
        const row = document.createElement('div');
        row.className = 'row';
        row.textContent = `<${s.tag}> — ${s.renders} renders | avg ${s.avgMs}ms | total ${s.totalMs}ms`;
        this.bodyEl.appendChild(row);
      }
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('devtools-overlay')) {
  customElements.define('devtools-overlay', YaffaDevToolsOverlayElement);
}

/**
 * Mounts the in-page `<devtools-overlay>` element into `document.body` (idempotent).
 */
export function mountDevToolsOverlay(): YaffaDevToolsOverlayElement | null {
  if (typeof document === 'undefined') return null;
  let existing = document.body.querySelector('devtools-overlay') as YaffaDevToolsOverlayElement | null;
  if (!existing) {
    existing = document.createElement('devtools-overlay') as YaffaDevToolsOverlayElement;
    document.body.appendChild(existing);
  }
  return existing;
}
