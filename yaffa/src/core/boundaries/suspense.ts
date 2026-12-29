import { effect } from '../reactivity/effect';
import type { ResourceState } from '../reactivity/types';

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Built-in `<suspense-boundary>` async boundary that coordinates loading and error states
 * across one or more `resource()` handles (or explicit `[loading]` / `[error]` flags).
 *
 * @example
 * ```html
 * <suspense-boundary [resources]="[userResource, tasksResource]">
 *   <div slot="fallback">Loading dashboard...</div>
 *   <div slot="error">Failed to load data.</div>
 *   <dashboard-view></dashboard-view>
 * </suspense-boundary>
 * ```
 */
export class YaffaSuspenseElement extends SafeHTMLElement {
  private _resources: ResourceState<unknown>[] = [];
  private _loading = false;
  private _error: unknown = null;
  private stopEffect: (() => void) | null = null;
  private root: ShadowRoot;
  private contentSlot: HTMLSlotElement;
  private fallbackWrap: HTMLDivElement;
  private errorWrap: HTMLDivElement;
  private errorMsgEl: HTMLSpanElement;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .yaffa-suspense-fallback, .yaffa-suspense-error { display: none; }
      .yaffa-suspense-fallback.active, .yaffa-suspense-error.active { display: block; }
    `;

    this.contentSlot = document.createElement('slot');

    this.fallbackWrap = document.createElement('div');
    this.fallbackWrap.className = 'yaffa-suspense-fallback';
    const fbSlot = document.createElement('slot');
    fbSlot.name = 'fallback';
    fbSlot.textContent = 'Loading...';
    this.fallbackWrap.appendChild(fbSlot);

    this.errorWrap = document.createElement('div');
    this.errorWrap.className = 'yaffa-suspense-error';
    this.errorWrap.setAttribute('role', 'alert');
    const errSlot = document.createElement('slot');
    errSlot.name = 'error';
    this.errorMsgEl = document.createElement('span');
    errSlot.appendChild(this.errorMsgEl);
    this.errorWrap.appendChild(errSlot);

    this.root.append(style, this.contentSlot, this.fallbackWrap, this.errorWrap);
  }

  public get resources(): ResourceState<unknown>[] {
    return this._resources;
  }

  public set resources(val: ResourceState<unknown> | ResourceState<unknown>[] | null | undefined) {
    this._resources = !val ? [] : Array.isArray(val) ? val : [val];
    this.bindEffect();
  }

  public get loading(): boolean {
    return this._loading;
  }

  public set loading(val: boolean) {
    this._loading = Boolean(val);
    this.syncView(this._loading, this._error);
  }

  public get error(): unknown {
    return this._error;
  }

  public set error(val: unknown) {
    this._error = val ?? null;
    this.syncView(this._loading, this._error);
  }

  public connectedCallback(): void {
    this.bindEffect();
  }

  public disconnectedCallback(): void {
    this.stopEffect?.();
    this.stopEffect = null;
  }

  private bindEffect(): void {
    this.stopEffect?.();
    this.stopEffect = null;
    if (this._resources.length === 0) {
      this.syncView(this._loading, this._error);
      return;
    }
    this.stopEffect = effect(() => {
      let isLoading = this._loading;
      let firstError: unknown = this._error;
      for (const r of this._resources) {
        if (r.loading()) isLoading = true;
        const err = r.error();
        if (err && !firstError) firstError = err;
      }
      this.syncView(isLoading, firstError);
    });
  }

  private syncView(isLoading: boolean, err: unknown): void {
    if (err) {
      this.contentSlot.style.display = 'none';
      this.fallbackWrap.classList.remove('active');
      this.errorWrap.classList.add('active');
      this.errorMsgEl.textContent = err instanceof Error ? err.message : String(err);
    } else if (isLoading) {
      this.contentSlot.style.display = 'none';
      this.errorWrap.classList.remove('active');
      this.fallbackWrap.classList.add('active');
    } else {
      this.contentSlot.style.display = '';
      this.fallbackWrap.classList.remove('active');
      this.errorWrap.classList.remove('active');
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('suspense-boundary')) {
  customElements.define('suspense-boundary', YaffaSuspenseElement);
}
