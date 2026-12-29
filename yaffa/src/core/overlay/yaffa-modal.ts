const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Built-in `<modal-dialog>` portal element that renders modal content in `document.body`
 * so it escapes Shadow DOM and `overflow: hidden` containers.
 *
 * Supports `[open]`, `[title]`, `[closeOnBackdrop]`, and `@close`.
 *
 * @example
 * ```html
 * <modal-dialog [open]="showModal" title="Confirm" @close="showModal = false">
 *   <p>Are you sure?</p>
 * </modal-dialog>
 * ```
 */
export class YaffaModalElement extends SafeHTMLElement {
  static get observedAttributes() {
    return ['open', 'title'];
  }

  private _open = false;
  private _title = '';
  private _closeOnBackdrop = true;
  private portalRoot: HTMLDivElement | null = null;
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this._open) {
      this.close();
    }
  };

  public get open(): boolean {
    return this._open;
  }

  public set open(val: boolean) {
    const next = Boolean(val);
    if (this._open !== next) {
      this._open = next;
      this.syncPortal();
    }
  }

  public get title(): string {
    return this.modalTitle;
  }

  public set title(val: string) {
    this.modalTitle = val;
  }

  public get modalTitle(): string {
    return this._title || this.getAttribute('title') || '';
  }

  public set modalTitle(val: string) {
    this._title = val ?? '';
    this.syncPortal();
  }

  public attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === 'open') {
      this.open = newVal !== null && newVal !== 'false';
    } else if (name === 'title') {
      this._title = newVal ?? '';
      this.syncPortal();
    }
  }

  public get closeOnBackdrop(): boolean {
    return this._closeOnBackdrop;
  }

  public set closeOnBackdrop(val: boolean) {
    this._closeOnBackdrop = Boolean(val);
  }

  public close(): void {
    if (!this._open) return;
    this._open = false;
    this.syncPortal();
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  public connectedCallback(): void {
    if (this.hasAttribute('open')) {
      this._open = this.getAttribute('open') !== 'false';
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', this.onKeyDown);
    }
    this.syncPortal();
  }

  public disconnectedCallback(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.onKeyDown);
    }
    this.destroyPortal();
  }

  private destroyPortal(): void {
    if (this.portalRoot) {
      // Move children back to host so re-opening preserves projected DOM
      const body = this.portalRoot.querySelector('[data-yaffa-modal-body]');
      if (body) {
        while (body.firstChild) {
          this.appendChild(body.firstChild);
        }
      }
      this.portalRoot.remove();
      this.portalRoot = null;
    }
  }

  private syncPortal(): void {
    if (typeof document === 'undefined') return;
    if (!this._open) {
      this.destroyPortal();
      return;
    }

    if (!this.portalRoot) {
      const backdrop = document.createElement('div');
      backdrop.setAttribute('data-yaffa-modal', '');
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.style.cssText =
        'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';
      backdrop.addEventListener('click', e => {
        if (this._closeOnBackdrop && e.target === backdrop) {
          this.close();
        }
      });

      const panel = document.createElement('div');
      panel.style.cssText =
        'background:#fff;color:#0f172a;border-radius:10px;max-width:520px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,0.25);overflow:hidden;font-family:system-ui,sans-serif;';

      const header = document.createElement('div');
      header.setAttribute('data-yaffa-modal-header', '');
      header.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e8f0;font-weight:600;';

      const titleEl = document.createElement('span');
      titleEl.setAttribute('data-yaffa-modal-title', '');
      titleEl.textContent = this.modalTitle;

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Close modal');
      closeBtn.textContent = '×';
      closeBtn.style.cssText =
        'background:none;border:none;font-size:20px;line-height:1;cursor:pointer;color:#64748b;';
      closeBtn.addEventListener('click', () => this.close());

      header.append(titleEl, closeBtn);

      const body = document.createElement('div');
      body.setAttribute('data-yaffa-modal-body', '');
      body.style.cssText = 'padding:18px;';
      while (this.firstChild) {
        body.appendChild(this.firstChild);
      }

      panel.append(header, body);
      backdrop.appendChild(panel);
      document.body.appendChild(backdrop);
      this.portalRoot = backdrop;
    } else {
      const titleEl = this.portalRoot.querySelector('[data-yaffa-modal-title]');
      if (titleEl) titleEl.textContent = this.modalTitle;
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('modal-dialog')) {
  customElements.define('modal-dialog', YaffaModalElement);
}
