const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

export const YAFFA_ERROR_EVENT = 'yaffa:error';

export interface YaffaErrorEventDetail {
  error: unknown;
  source: HTMLElement;
}

/**
 * Method decorator that turns a component into an error boundary for its subtree.
 * The decorated method receives `(error, source)` whenever a descendant throws during mount or update.
 *
 * @example
 * ```ts
 * @ErrorBoundary()
 * handleChildError(error: unknown) {
 *   this.errorMessage = String(error);
 * }
 * ```
 */
export function ErrorBoundary() {
  return function (target: object, propertyKey: string) {
    const host = target as { __errorBoundaryMethod?: string };
    host.__errorBoundaryMethod = propertyKey;
  };
}

/**
 * Built-in `<error-boundary>` element that catches template and lifecycle errors
 * from any descendant component and renders either `<slot name="fallback">` or a default fallback UI.
 */
export class YaffaErrorBoundaryElement extends SafeHTMLElement {
  static get observedAttributes() {
    return ['fallback'];
  }

  public error: unknown = null;
  private _fallback: string | ((error: unknown) => string) = 'Something went wrong.';
  private hasCustomFallback = false;
  private root?: ShadowRoot;
  private contentSlot?: HTMLSlotElement;
  private fallbackWrap?: HTMLDivElement;
  private defaultMsgEl?: HTMLDivElement;

  constructor() {
    super();
    if (typeof document !== 'undefined') {
      this.root = this.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        .yaffa-eb-fallback {
          display: none;
          padding: 12px 16px;
          border: 1px solid #fecaca;
          background: #fef2f2;
          color: #991b1b;
          border-radius: 8px;
          font-family: system-ui, sans-serif;
        }
        .yaffa-eb-fallback.active { display: block; }
      `;

      this.contentSlot = document.createElement('slot');

      this.fallbackWrap = document.createElement('div');
      this.fallbackWrap.className = 'yaffa-eb-fallback';
      this.fallbackWrap.setAttribute('role', 'alert');

      const fallbackSlot = document.createElement('slot');
      fallbackSlot.name = 'fallback';

      this.defaultMsgEl = document.createElement('div');
      this.defaultMsgEl.className = 'yaffa-eb-default';
      fallbackSlot.appendChild(this.defaultMsgEl);

      this.fallbackWrap.appendChild(fallbackSlot);
      this.root.append(style, this.contentSlot, this.fallbackWrap);
      this.addEventListener(YAFFA_ERROR_EVENT, this.onYaffaError);
    }
  }

  public get fallback(): string | ((error: unknown) => string) {
    return this._fallback;
  }

  public set fallback(val: string | ((error: unknown) => string)) {
    this.hasCustomFallback = true;
    this._fallback = val;
    if (this.error !== null) this.renderState();
  }

  public attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === 'fallback' && !this.hasCustomFallback && newVal !== null) {
      this._fallback = newVal;
      if (this.error !== null) this.renderState();
    }
  }

  private onYaffaError = (event: Event) => {
    const custom = event as CustomEvent<YaffaErrorEventDetail>;
    custom.preventDefault();
    custom.stopPropagation();
    this.error = custom.detail?.error ?? new Error('Unknown component error');
    this.renderState();
    this.dispatchEvent(new CustomEvent('error', { detail: custom.detail, bubbles: false }));
  };

  public connectedCallback(): void {
    if (!this.hasCustomFallback) {
      const attrFallback = this.getAttribute('fallback');
      if (attrFallback) this._fallback = attrFallback;
    }
    this.addEventListener(YAFFA_ERROR_EVENT, this.onYaffaError);
  }

  public disconnectedCallback(): void {
    this.removeEventListener(YAFFA_ERROR_EVENT, this.onYaffaError);
  }

  /**
   * Clears the captured error and restores normal slot rendering.
   */
  public reset(): void {
    this.error = null;
    this.renderState();
  }

  private renderState(): void {
    if (!this.contentSlot || !this.fallbackWrap || !this.defaultMsgEl) return;
    if (this.error !== null) {
      this.contentSlot.style.display = 'none';
      this.fallbackWrap.classList.add('active');
      let msg: string;
      if (typeof this._fallback === 'function') {
        try {
          msg = this._fallback(this.error);
        } catch {
          msg = this.error instanceof Error ? this.error.message : String(this.error);
        }
      } else {
        msg = this._fallback || (this.error instanceof Error ? this.error.message : String(this.error));
      }
      this.defaultMsgEl.textContent = msg;
    } else {
      this.contentSlot.style.display = '';
      this.fallbackWrap.classList.remove('active');
      this.defaultMsgEl.textContent = '';
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('error-boundary')) {
  customElements.define('error-boundary', YaffaErrorBoundaryElement);
}
