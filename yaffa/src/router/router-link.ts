import { Router } from "./router";
import type { QueryParams, RegisteredRoutePath } from "./types";

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Navigation link custom element (`<router-link>`) supporting typesafe `to`, `[to]`, `[query]`,
 * `replace`, and `merge-query` (`[mergeQuery]`). Automatically updates `<a href>` and toggles
 * the `active` CSS class on exact or prefix route matches.
 *
 * @example
 * ```html
 * <!-- Static link -->
 * <router-link to="/">Home</router-link>
 *
 * <!-- Dynamic link with query parameters -->
 * <router-link [to]="'/tasks/' + task.id" [query]="{ tab: 'details' }">
 *   View Task
 * </router-link>
 *
 * <!-- Merge into current query params without pushing history -->
 * <router-link to="/tasks" [query]="{ page: 2 }" merge-query replace>
 *   Page 2
 * </router-link>
 * ```
 */
export class RouterLink extends SafeHTMLElement {
  static get observedAttributes() {
    return ['to', 'query', 'replace', 'merge-query', 'prefetch'];
  }

  private anchor: HTMLAnchorElement;
  private _query?: QueryParams;
  private _replace = false;
  private _mergeQuery = false;

  private handleClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    const to = this.getAttribute('to');
    if (to) {
      void Router.navigate(to as RegisteredRoutePath, {
        query: this.resolvedQuery,
        replace: this.replace,
        mergeQuery: this.mergeQuery
      });
    }
  };

  constructor() {
    super();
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

  /**
   * Target route path (mirrors the `to` attribute, validated against `YaffaRouteRegistry`).
   * @example `<router-link to="/tasks/1">` or `<router-link [to]="'/tasks/' + id">`
   */
  public get to(): RegisteredRoutePath {
    return (this.getAttribute('to') || '') as RegisteredRoutePath;
  }

  public set to(value: RegisteredRoutePath) {
    this.setAttribute('to', value ?? '');
  }

  /**
   * Query parameters object bound via `[query]="{ key: value }"` (or `query="a=1&b=2"` attribute).
   * `null` and `undefined` keys are omitted (or removed when `mergeQuery` is enabled).
   * @example `<router-link to="/tasks" [query]="{ filter: 'active', page: 1 }">`
   */
  public get query(): QueryParams | undefined {
    return this._query;
  }

  public set query(value: QueryParams | undefined) {
    this._query = value;
    this.updateHref();
  }

  /**
   * When `true` (or `replace` attribute present), replaces the current browser history entry instead of pushing.
   * @example `<router-link to="/login" replace>`
   */
  public get replace(): boolean {
    return this._replace || this.hasAttribute('replace');
  }

  public set replace(value: boolean) {
    this._replace = Boolean(value);
  }

  /**
   * When `true` (or `merge-query` attribute present), merges `[query]` with existing URL query parameters.
   * @example `<router-link to="/tasks" [query]="{ page: 2 }" merge-query>`
   */
  public get mergeQuery(): boolean {
    return this._mergeQuery || this.hasAttribute('merge-query');
  }

  public set mergeQuery(value: boolean) {
    this._mergeQuery = Boolean(value);
    this.updateHref();
  }

  private get resolvedQuery(): QueryParams | undefined {
    if (this._query) return this._query;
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

  private handlePrefetch = () => {
    if (this.getAttribute('prefetch') === 'hover') {
      const to = this.getAttribute('to');
      if (to) void Router.prefetch(to);
    }
  };

  public connectedCallback() {
    this.updateHref();
    this.anchor.addEventListener('click', this.handleClick);
    this.anchor.addEventListener('mouseenter', this.handlePrefetch);
    this.anchor.addEventListener('focus', this.handlePrefetch);
    Router.registerLink(this);
  }

  public disconnectedCallback() {
    this.anchor.removeEventListener('click', this.handleClick);
    this.anchor.removeEventListener('mouseenter', this.handlePrefetch);
    this.anchor.removeEventListener('focus', this.handlePrefetch);
    Router.unregisterLink(this);
  }

  public attributeChangedCallback() {
    this.updateHref();
    this.syncActive(window.location.pathname);
  }

  public syncActive(currentPath: string) {
    const rawTarget = (this.getAttribute('to') || '').split('?')[0];
    const target = rawTarget.length > 1 ? rawTarget.replace(/\/$/, '') : rawTarget;
    const normalizedCurrent = currentPath.length > 1 ? currentPath.replace(/\/$/, '') : currentPath;
    const isExact = target === normalizedCurrent;
    const isPrefix = target !== '/' && target !== '' && normalizedCurrent.startsWith(target + '/');
    this.anchor.classList.toggle('active', isExact || isPrefix);
  }

  private updateHref() {
    const to = this.getAttribute('to');
    if (!to) {
      this.anchor.setAttribute('href', '#');
      return;
    }
    const query = this.resolvedQuery;
    const href =
      query || this.mergeQuery
        ? Router.buildUrl(to as RegisteredRoutePath, query, this.mergeQuery)
        : to;
    this.anchor.setAttribute('href', href);
  }
}
