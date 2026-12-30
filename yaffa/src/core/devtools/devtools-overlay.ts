import { hmrRegistry } from '../component/hmr';
import { Injector } from '../di';
import {
  clearDevToolsHistory,
  DevToolsConfig,
  DevToolsModule,
  getDevToolsRequests,
  getHistoryState,
  isProductionEnvironment,
  jumpToHistory,
  recordDevToolsEvent,
  resolveDevToolsModules,
  setDevToolsMaxHistory,
  stepHistoryBack,
  stepHistoryForward,
  subscribeDevToolsHistory,
} from './history';
import { getRenderStats, resetRenderStats } from './profiler';

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

const TAB_LABELS: Record<DevToolsModule, string> = {
  components: 'Components',
  state: 'State',
  requests: 'Requests',
  routes: 'Routes',
  di: 'DI',
  profiler: 'Profiler',
};

/**
 * Self-contained in-page DevTools overlay (`<devtools-overlay>`) powered by `window.__YAFFA__`.
 * Configurable per-module (`components`, `state`, `requests`, `routes`, `di`, `profiler`),
 * never mounted in production, and equipped with backward/forward time-travel history.
 */
export class YaffaDevToolsOverlayElement extends SafeHTMLElement {
  private root?: ShadowRoot;
  private isOpen = false;
  private enabledModules: DevToolsModule[] = resolveDevToolsModules('all');
  private activeTab: DevToolsModule = 'components';
  private panelEl?: HTMLDivElement;
  private tabsEl?: HTMLDivElement;
  private historyBarEl?: HTMLDivElement;
  private bodyEl?: HTMLDivElement;
  private unsubscribeHistory?: () => void;

  constructor() {
    super();
    if (typeof document !== 'undefined') {
      this.root = this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        :host { position: fixed; bottom: 14px; right: 14px; z-index: 99999; font-family: system-ui, -apple-system, sans-serif; font-size: 12px; color: #e2e8f0; }
        .toggle { background: #0f172a; color: #38bdf8; border: 1px solid #334155; border-radius: 999px; padding: 6px 12px; cursor: pointer; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,0.3); }
        .panel { display: none; width: 460px; max-height: 500px; background: #0f172a; border: 1px solid #334155; border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,0.45); overflow: hidden; margin-bottom: 8px; flex-direction: column; }
        .panel.open { display: flex; }
        .tabs { display: flex; border-bottom: 1px solid #1e293b; background: #1e293b; flex-wrap: wrap; }
        .tab { flex: 1; padding: 8px 6px; background: none; border: none; color: #94a3b8; cursor: pointer; font-size: 11px; font-weight: 600; white-space: nowrap; }
        .tab.active { color: #38bdf8; border-bottom: 2px solid #38bdf8; }
        .history-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: #0b1220; border-bottom: 1px solid #1e293b; font-size: 11px; }
        .history-status { flex: 1; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .body { padding: 10px 12px; overflow: auto; max-height: 370px; }
        .row { padding: 6px 8px; border-bottom: 1px solid #1e293b; }
        .row.clickable { cursor: pointer; }
        .row.clickable:hover { background: #1e293b; }
        .row.current { background: #172554; border-left: 3px solid #38bdf8; }
        .tag { color: #38bdf8; font-weight: 600; font-family: monospace; }
        .badge { display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 10px; font-weight: 600; margin-right: 6px; background: #1e293b; color: #38bdf8; text-transform: uppercase; }
        .prop { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
        .prop input { background: #1e293b; color: #f8fafc; border: 1px solid #334155; border-radius: 4px; padding: 2px 6px; font-size: 11px; flex: 1; }
        .btn { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 4px; padding: 3px 8px; cursor: pointer; font-size: 11px; }
        .btn:disabled { opacity: 0.4; cursor: not-allowed; }
        pre { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; font-size: 11px; color: #cbd5e1; }
      `;

      const panel = document.createElement('div');
      panel.className = 'panel';
      this.panelEl = panel;

      const tabs = document.createElement('div');
      tabs.className = 'tabs';
      this.tabsEl = tabs;

      const historyBar = document.createElement('div');
      historyBar.className = 'history-bar';
      this.historyBarEl = historyBar;

      const body = document.createElement('div');
      body.className = 'body';
      this.bodyEl = body;

      panel.append(tabs, historyBar, body);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'toggle';
      toggle.textContent = 'Yaffa DevTools';
      toggle.addEventListener('click', () => this.toggle());

      this.root.append(style, panel, toggle);
      this.rebuildTabs();
    }
  }

  public connectedCallback(): void {
    this.unsubscribeHistory = subscribeDevToolsHistory(() => {
      if (this.isOpen) this.render();
    });
  }

  public disconnectedCallback(): void {
    this.unsubscribeHistory?.();
    this.unsubscribeHistory = undefined;
  }

  /**
   * Configures which modules are loaded in this DevTools overlay instance.
   */
  public configure(config: Pick<DevToolsConfig, 'modules' | 'maxHistory'>): void {
    if (config.maxHistory !== undefined) {
      setDevToolsMaxHistory(config.maxHistory);
    }
    this.enabledModules = resolveDevToolsModules(config.modules);
    if (!this.enabledModules.includes(this.activeTab)) {
      this.activeTab = this.enabledModules[0];
    }
    this.rebuildTabs();
    if (this.isOpen) this.render();
  }

  public getEnabledModules(): DevToolsModule[] {
    return [...this.enabledModules];
  }

  private rebuildTabs(): void {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = '';
    for (const tab of this.enabledModules) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab';
      btn.dataset.tab = tab;
      btn.textContent = TAB_LABELS[tab];
      btn.addEventListener('click', () => {
        this.activeTab = tab;
        this.render();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  public toggle(force?: boolean): void {
    this.isOpen = force !== undefined ? force : !this.isOpen;
    this.panelEl?.classList.toggle('open', this.isOpen);
    if (this.isOpen) this.render();
  }

  public selectTab(tab: DevToolsModule): void {
    if (!this.enabledModules.includes(tab)) return;
    this.activeTab = tab;
    this.render();
  }

  private renderHistoryBar(): void {
    if (!this.historyBarEl) return;
    const { entries, cursor, canGoBack, canGoForward } = getHistoryState();
    this.historyBarEl.innerHTML = '';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn';
    backBtn.dataset.action = 'history-back';
    backBtn.textContent = '◀';
    backBtn.title = 'Step backward';
    backBtn.disabled = !canGoBack;
    backBtn.addEventListener('click', () => {
      stepHistoryBack();
      this.render();
    });

    const fwdBtn = document.createElement('button');
    fwdBtn.type = 'button';
    fwdBtn.className = 'btn';
    fwdBtn.dataset.action = 'history-forward';
    fwdBtn.textContent = '▶';
    fwdBtn.title = 'Step forward';
    fwdBtn.disabled = !canGoForward;
    fwdBtn.addEventListener('click', () => {
      stepHistoryForward();
      this.render();
    });

    const status = document.createElement('span');
    status.className = 'history-status';
    if (entries.length === 0) {
      status.textContent = 'History: 0 / 0';
    } else {
      const current = entries[cursor];
      status.textContent = `Step ${cursor + 1} / ${entries.length} · ${current.type}: ${current.label}`;
    }

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn';
    clearBtn.dataset.action = 'history-clear';
    clearBtn.textContent = 'Clear';
    clearBtn.disabled = entries.length === 0;
    clearBtn.addEventListener('click', () => {
      clearDevToolsHistory();
      this.render();
    });

    this.historyBarEl.append(backBtn, fwdBtn, status, clearBtn);
  }

  public render(): void {
    if (!this.root || !this.bodyEl) return;
    this.root.querySelectorAll<HTMLButtonElement>('.tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === this.activeTab);
    });

    this.renderHistoryBar();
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
                const prevVal = proxy[key];
                const nextVal =
                  typeof val === 'number'
                    ? Number(input.value)
                    : typeof val === 'boolean'
                      ? input.value === 'true'
                      : input.value;
                proxy[key] = nextVal;
                const proxyRef = typeof WeakRef !== 'undefined' ? new WeakRef(proxy) : null;
                recordDevToolsEvent({
                  type: 'component',
                  label: `<${tag}>.${key}`,
                  detail: { tag, key, prev: prevVal, next: nextVal },
                  restore: () => {
                    const target = proxyRef ? proxyRef.deref() : proxy;
                    if (target) target[key] = nextVal;
                  },
                });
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

    if (this.activeTab === 'state') {
      const { entries, cursor } = getHistoryState();
      if (entries.length === 0) {
        this.bodyEl.textContent = 'No state or data-flow events recorded yet.';
        return;
      }
      entries.forEach((entry, idx) => {
        const row = document.createElement('div');
        row.className = `row clickable${idx === cursor ? ' current' : ''}`;
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = entry.type;
        const title = document.createElement('strong');
        title.textContent = `#${idx + 1} ${entry.label}`;
        row.append(badge, title);
        row.addEventListener('click', () => {
          jumpToHistory(idx);
          this.render();
        });
        if (idx === cursor && entry.detail !== undefined) {
          const pre = document.createElement('pre');
          try {
            pre.textContent = JSON.stringify(entry.detail, null, 2);
          } catch {
            pre.textContent = String(entry.detail);
          }
          row.appendChild(pre);
        }
        this.bodyEl!.appendChild(row);
      });
      return;
    }

    if (this.activeTab === 'requests') {
      const reqs = getDevToolsRequests();
      if (reqs.length === 0) {
        this.bodyEl.textContent = 'No HTTP or WebSocket requests recorded yet.';
        return;
      }
      for (const req of reqs) {
        const row = document.createElement('div');
        row.className = 'row';
        const statusText = req.status !== undefined ? ` [${req.status}]` : '';
        const durText = req.durationMs !== undefined ? ` (${req.durationMs}ms)` : '';
        const kindBadge = document.createElement('span');
        kindBadge.className = 'badge';
        kindBadge.textContent = req.kind;
        const methodTag = document.createElement('span');
        methodTag.className = 'tag';
        methodTag.textContent = req.method;
        row.append(kindBadge, methodTag, document.createTextNode(` ${req.url}${statusText}${durText}`));
        if (req.error) {
          const errPre = document.createElement('pre');
          errPre.textContent = `Error: ${req.error}`;
          row.appendChild(errPre);
        }
        this.bodyEl.appendChild(row);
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

/**
 * Configures and optionally mounts the in-page `<devtools-overlay>` in development.
 * **Never** mounts in production (`NODE_ENV === 'production'` or `import.meta.env.PROD === true`).
 * Passing `{ enabled: false }` removes any existing overlay.
 */
export function mountDevToolsOverlay(config: DevToolsConfig = {}): YaffaDevToolsOverlayElement | null {
  if (typeof document === 'undefined') return null;

  const existing = document.body.querySelector('devtools-overlay') as YaffaDevToolsOverlayElement | null;

  // Hard guard: never show DevTools in production, even if enabled: true
  if (isProductionEnvironment(config.isProduction) || config.enabled === false) {
    existing?.remove();
    return null;
  }

  if (typeof customElements !== 'undefined' && !customElements.get('devtools-overlay')) {
    customElements.define('devtools-overlay', YaffaDevToolsOverlayElement);
  }

  const el = existing ?? (document.createElement('devtools-overlay') as YaffaDevToolsOverlayElement);
  el.configure({ modules: config.modules, maxHistory: config.maxHistory });
  if (!existing) {
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Alias for {@link mountDevToolsOverlay} for configuring DevTools at app startup.
 */
export const configureDevTools = mountDevToolsOverlay;
