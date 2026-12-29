const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Built-in `<tooltip-overlay>` element that renders floating tooltip content in `document.body`
 * so it escapes Shadow DOM and `overflow: hidden` containers.
 *
 * @example
 * ```html
 * <tooltip-overlay text="Save changes">
 *   <button>Save</button>
 * </tooltip-overlay>
 * ```
 */
export class YaffaTooltipElement extends SafeHTMLElement {
  private _text = '';
  private tipEl: HTMLDivElement | null = null;

  public get text(): string {
    return this._text || this.getAttribute('text') || '';
  }

  public set text(val: string) {
    this._text = val ?? '';
    if (this.tipEl) {
      this.tipEl.textContent = this.text;
    }
  }

  private onShow = () => {
    const content = this.text;
    if (!content || typeof document === 'undefined') return;
    if (!this.tipEl) {
      this.tipEl = document.createElement('div');
      this.tipEl.setAttribute('role', 'tooltip');
      this.tipEl.setAttribute('data-yaffa-tooltip', '');
      this.tipEl.style.cssText =
        'position:fixed;z-index:10001;pointer-events:none;padding:5px 9px;border-radius:5px;font-size:12px;background:#0f172a;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,0.2);font-family:system-ui,sans-serif;';
      document.body.appendChild(this.tipEl);
    }
    this.tipEl.textContent = content;
    const rect = this.getBoundingClientRect();
    this.tipEl.style.top = `${Math.max(4, rect.top - 32)}px`;
    this.tipEl.style.left = `${Math.max(4, rect.left + rect.width / 2)}px`;
    this.tipEl.style.transform = 'translateX(-50%)';
  };

  private onHide = () => {
    if (this.tipEl) {
      this.tipEl.remove();
      this.tipEl = null;
    }
  };

  public connectedCallback(): void {
    this.style.display = 'inline-block';
    this.addEventListener('mouseenter', this.onShow);
    this.addEventListener('focusin', this.onShow);
    this.addEventListener('mouseleave', this.onHide);
    this.addEventListener('focusout', this.onHide);
  }

  public disconnectedCallback(): void {
    this.onHide();
    this.removeEventListener('mouseenter', this.onShow);
    this.removeEventListener('focusin', this.onShow);
    this.removeEventListener('mouseleave', this.onHide);
    this.removeEventListener('focusout', this.onHide);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('tooltip-overlay')) {
  customElements.define('tooltip-overlay', YaffaTooltipElement);
}
