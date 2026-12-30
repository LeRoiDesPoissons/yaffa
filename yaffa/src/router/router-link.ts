import { Router } from "./router";
import type { QueryParams, RegisteredRoutePath } from "./types";

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Navigation link custom element (`<router-link>`) supporting typesafe `to`, `[to]`, `[query]`,
 * `replace`, `merge-query` (`[mergeQuery]`), and `prefetch="hover"`.
 */
export class RouterLink extends SafeHTMLElement {
  static get observedAttributes() {
    return ['to', 'query', 'replace', 'merge-query', 'prefetch'];
  }

  private anchor?: HTMLAnchorElement;
  private _query?: QueryParams;
  private _replace: boolean | null = null;
  private _mergeQuery: boolean | null = null;

  private sanitizeTargetUrl(raw: string): string | null {
    const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    if (!cleaned) return null;
    // Strip embedded whitespace/tabs when testing for dangerous schemes
    const schemeTest = cleaned.replace(/\s+/g, '');
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(schemeTest) && !/^https?:/i.test(schemeTest)) {
      return null;
    }
    return cleaned;
  }

  private handleClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    const rawTo = this.getAttribute('to');
    if (!rawTo) return;
    const cleaned = this.sanitizeTargetUrl(rawTo);
    if (!cleaned) {
      e.preventDefault();
      return;
    }
    if (typeof window !== 'undefined' && (/^https?:\/\//i.test(cleaned) || cleaned.startsWith('//'))) {
      try {
        const targetOrigin = new URL(cleaned, window.location.origin).origin;
        if (targetOrigin !== window.location.origin) {
          // Allow browser to handle external cross-origin navigation natively
          return;
        }
      } catch {
        e.preventDefault();
        return;
      }
    }
    e.preventDefault();
    void Router.navigate(cleaned as RegisteredRoutePath, {
      query: this.resolvedQuery,
      replace: this.replace,
      mergeQuery: this.mergeQuery
    });
  };

  private handlePrefetch = () => {
    if (this.getAttribute('prefetch') === 'hover') {
      const to = this.getAttribute('to');
      if (to) void Router.prefetch(to);
    }
  };

  constructor() {
    super();
    if (typeof document !== 'undefined') {
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          a { color: inherit; text-decoration: none; cursor: pointer; }
          a.active { font-weight: bold; text-decoration: underline; }
        </style>
        <a part="link"><slot></slot></a>
      `;
      this.anchor = root.querySelector('a')!;
    }
  }

  public get to(): RegisteredRoutePath {
    return (this.getAttribute('to') || '') as RegisteredRoutePath;
  }

  public set to(value: RegisteredRoutePath) {
    this.setAttribute('to', value ?? '');
  }

  public get query(): QueryParams | undefined {
    return this.resolvedQuery;
  }

  public set query(value: QueryParams | undefined) {
    this._query = value;
    this.updateHref();
  }

  public get replace(): boolean {
    if (this._replace !== null) return this._replace;
    const attr = this.getAttribute('replace');
    return attr !== null && attr !== 'false';
  }

  public set replace(value: boolean) {
    this._replace = Boolean(value);
    if (!this._replace && this.hasAttribute('replace')) {
      this.removeAttribute('replace');
    }
  }

  public get mergeQuery(): boolean {
    if (this._mergeQuery !== null) return this._mergeQuery;
    const attr = this.getAttribute('merge-query');
    return attr !== null && attr !== 'false';
  }

  public set mergeQuery(value: boolean) {
    this._mergeQuery = Boolean(value);
    if (!this._mergeQuery && this.hasAttribute('merge-query')) {
      this.removeAttribute('merge-query');
    }
    this.updateHref();
  }

  private get resolvedQuery(): QueryParams | undefined {
    if (this._query !== undefined) return this._query;
    const attr = this.getAttribute('query');
    if (!attr) return undefined;
    try {
      const parsed = JSON.parse(attr);
      if (parsed && typeof parsed === 'object') return parsed as QueryParams;
    } catch {
      const params: QueryParams = {};
      new URLSearchParams(attr).forEach((v, k) => {
        params[k] = v;
      });
      return params;
    }
    return undefined;
  }

  public connectedCallback() {
    this.updateHref();
    this.anchor?.addEventListener('click', this.handleClick);
    this.anchor?.addEventListener('mouseenter', this.handlePrefetch);
    this.anchor?.addEventListener('focus', this.handlePrefetch);
    Router.registerLink(this);
  }

  public disconnectedCallback() {
    this.anchor?.removeEventListener('click', this.handleClick);
    this.anchor?.removeEventListener('mouseenter', this.handlePrefetch);
    this.anchor?.removeEventListener('focus', this.handlePrefetch);
    Router.unregisterLink(this);
  }

  public attributeChangedCallback() {
    this.updateHref();
    this.syncActive(Router.current.path);
  }

  public syncActive(currentPath: string) {
    if (this.mergeQuery) {
      this.updateHref();
    }
    if (!this.anchor) return;
    const rawTarget = (this.getAttribute('to') || '').split('?')[0].split('#')[0];
    const target = rawTarget.length > 1 ? rawTarget.replace(/\/$/, '') : rawTarget;
    const normalizedCurrent = currentPath.length > 1 ? currentPath.replace(/\/$/, '') : currentPath;
    const isExact = target === normalizedCurrent;
    const isPrefix = target !== '/' && target !== '' && normalizedCurrent.startsWith(target + '/');
    this.anchor.classList.toggle('active', isExact || isPrefix);
  }

  private updateHref() {
    if (!this.anchor) return;
    const to = this.getAttribute('to');
    if (!to) {
      this.anchor.setAttribute('href', '#');
      return;
    }
    const cleaned = this.sanitizeTargetUrl(to);
    if (!cleaned) {
      this.anchor.setAttribute('href', '#');
      return;
    }
    const query = this.resolvedQuery;
    const href =
      query || this.mergeQuery
        ? Router.buildUrl(cleaned as RegisteredRoutePath, query, this.mergeQuery)
        : cleaned;
    this.anchor.setAttribute('href', href);
  }
}
