import { effect } from '../reactivity/effect';
import { ref } from '../reactivity/ref';
import type { ResourceState } from '../reactivity/types';

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

function shallowEqual(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * Built-in `<suspense-boundary>` async boundary that coordinates loading and error states
 * across one or more `resource()` handles (or explicit `[loading]` / `[error]` flags).
 */
export class YaffaSuspenseElement extends SafeHTMLElement {
  private _resources: Array<ResourceState<unknown> | null | undefined> = [];
  private loadingRef = ref(false);
  private errorRef = ref<unknown>(null);
  private stopEffect: (() => void) | null = null;
  private root?: ShadowRoot;
  private contentSlot?: HTMLSlotElement;
  private fallbackWrap?: HTMLDivElement;
  private errorWrap?: HTMLDivElement;
  private errorMsgEl?: HTMLSpanElement;

  constructor() {
    super();
    if (typeof document !== 'undefined') {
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
  }

  public get resources(): Array<ResourceState<unknown> | null | undefined> {
    return this._resources;
  }

  public set resources(
    val: ResourceState<unknown> | Array<ResourceState<unknown> | null | undefined> | null | undefined
  ) {
    const next = !val ? [] : Array.isArray(val) ? val : [val];
    if (shallowEqual(this._resources, next)) return;
    this._resources = next;
    this.bindEffect();
  }

  public get loading(): boolean {
    return this.loadingRef();
  }

  public set loading(val: boolean) {
    this.loadingRef.set(Boolean(val));
  }

  public get error(): unknown {
    return this.errorRef();
  }

  public set error(val: unknown) {
    this.errorRef.set(val ?? null);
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
    if (!this.isConnected) return;

    this.stopEffect = effect(() => {
      let isLoading = this.loadingRef();
      let firstError: unknown = this.errorRef();
      for (const r of this._resources) {
        if (!r) continue;
        if (r.loading()) isLoading = true;
        const err = r.error();
        if (err && !firstError) firstError = err;
      }
      this.syncView(isLoading, firstError);
    });
  }

  private syncView(isLoading: boolean, err: unknown): void {
    if (!this.contentSlot || !this.fallbackWrap || !this.errorWrap || !this.errorMsgEl) return;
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
