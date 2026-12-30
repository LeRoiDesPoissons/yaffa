import { recordDevToolsEvent } from "../core/devtools/history";
import { ModuleConstructor, ModuleWithProviders, prefixRoutes, registerModule } from "../core/module";
import { ref } from "../core/reactivity";
import { ComponentConstructor, Constructor } from "../core/types";
import { RouterLink } from "./router-link";
import { RouterOutlet } from "./router-outlet";
import type { MatchedRouteLevel, NavigateOptions, QueryParams, RegisteredRoutePath, Route, RouteListener, RouteSnapshot } from "./types";

const FORBIDDEN_ROUTE_PROPS = new Set(['__proto__', 'constructor', 'prototype']);

const PROTECTED_ELEMENT_PROPS = new Set([
  'style', 'className', 'innerHTML', 'outerHTML', 'textContent', 'outerText',
  'tagName', 'slot', 'hidden', 'dir', 'lang', 'title', 'srcdoc'
]);

const MAX_REDIRECT_DEPTH = 10;

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Client-side history router supporting nested `<router-outlet>` views, `:params`,
 * `redirectTo`, `canActivate`/`canDeactivate` guards, `resolve` data loaders,
 * `loadingComponent`/`errorComponent` boundaries, and lazy loading.
 */
export class RouterService {
  private routes: Route[] = [];
  private outlets = new Set<RouterOutlet>();
  private links = new Set<RouterLink>();
  private listeners = new Set<RouteListener>();
  private activeChain: MatchedRouteLevel[] = [];
  private renderedChain: MatchedRouteLevel[] = [];
  private isStarted = false;
  private navigationId = 0;
  private currentRef = ref<RouteSnapshot>({ path: '/', params: {}, query: {}, data: {} });
  private loadingRef = ref<boolean>(false);
  private errorRef = ref<unknown>(null);
  private prefetchedRoutes = new WeakMap<Route, Promise<void>>();
  private compiledRouteCache = new WeakMap<Route, Map<string, { regex: RegExp; paramNames: string[] }>>();
  private lastCommittedUrl = '';
  private onPopState = () => {
    void this.handlePopState();
  };

  /** Reactive snapshot of the current route (`path`, `params`, `query`, `data`). */
  public get current(): RouteSnapshot {
    return this.currentRef();
  }

  public set current(next: RouteSnapshot) {
    this.currentRef.set(next);
  }

  /** Reactive loading flag (`true` while async route loaders or resolvers are running). */
  public get loading(): boolean {
    return this.loadingRef();
  }

  /** Reactive error from the last failed navigation (`null` when healthy). */
  public get error(): unknown {
    return this.errorRef();
  }

  /** Clears all registered routes, listeners, and resets active navigation state (used by `TestHarness.reset()`). */
  public reset(): void {
    if (this.isStarted && typeof window !== 'undefined') {
      window.removeEventListener('popstate', this.onPopState);
    }
    this.isStarted = false;
    this.routes = [];
    this.activeChain = [];
    this.renderedChain = [];
    this.listeners.clear();
    this.navigationId = 0;
    this.prefetchedRoutes = new WeakMap();
    this.compiledRouteCache = new WeakMap();
    this.lastCommittedUrl = '';
    this.currentRef.set({ path: '/', params: {}, query: {}, data: {} });
    this.loadingRef.set(false);
    this.errorRef.set(null);
  }

  /** Subscribes to route snapshot changes; immediately invokes `listener` with the current snapshot. */
  public subscribe(listener: RouteListener): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  /** Appends route definitions to the router and re-resolves the current URL if already started. */
  public addRoutes(routes: Route[]) {
    this.routes.push(...routes);
    if (this.isStarted) {
      void this.resolveLocation();
    }
  }

  public registerRoutes(routes: Route[]) {
    this.routes = [...routes];
    this.init();
  }

  public init() {
    if (typeof window === 'undefined') return;
    if (!this.isStarted) {
      this.isStarted = true;
      window.addEventListener('popstate', this.onPopState);
    }
    void this.resolveLocation();
  }

  private async handlePopState() {
    const navId = ++this.navigationId;
    const outcome = await this.runDeactivateGuards(navId);
    if (navId !== this.navigationId) return;
    if (!outcome.allow) {
      if (this.lastCommittedUrl && typeof window !== 'undefined') {
        window.history.pushState({}, '', this.lastCommittedUrl);
      }
      return;
    }
    if (outcome.redirectTo) {
      await this.resolveLocation({
        targetUrl: outcome.redirectTo,
        historyMode: 'replace',
        scrollToTop: true,
        navId,
        redirectDepth: 1
      });
      return;
    }
    await this.resolveLocation({ navId });
  }

  public registerOutlet(outlet: RouterOutlet) {
    this.outlets.add(outlet);
    this.renderOutlet(outlet);
  }

  public unregisterOutlet(outlet: RouterOutlet) {
    this.outlets.delete(outlet);
  }

  public registerLink(link: RouterLink) {
    this.links.add(link);
    link.syncActive(this.current.path);
  }

  public unregisterLink(link: RouterLink) {
    this.links.delete(link);
  }

  public joinPaths(base: string, segment: string): string {
    if (!segment || segment === '/') return base || '/';
    const cleanBase = base === '/' ? '' : base.replace(/\/$/, '');
    const cleanSeg = segment.startsWith('/') ? segment : `/${segment}`;
    return `${cleanBase}${cleanSeg}`;
  }

  private async runDeactivateGuards(navId: number): Promise<{ allow: boolean; redirectTo?: string }> {
    for (let i = this.renderedChain.length - 1; i >= 0; i--) {
      const guard = this.renderedChain[i].route.canDeactivate;
      if (guard) {
        const outlet = Array.from(this.outlets).find(o => o.depth === i);
        const child = outlet?.firstElementChild as (Element & { __proxy?: unknown }) | null;
        const activeComponent = child?.__proxy ?? child ?? null;
        const verdict = await guard(activeComponent, this.current);
        if (navId !== this.navigationId) return { allow: false };
        if (verdict === false) return { allow: false };
        if (typeof verdict === 'string') {
          return { allow: true, redirectTo: verdict };
        }
      }
    }
    return { allow: true };
  }

  /** Builds a relative URL string by applying optional `query` parameters (with optional merge against current URL). */
  public buildUrl(to: RegisteredRoutePath, query?: QueryParams, mergeQuery = false): string {
    const cleaned = String(to ?? '').replace(/[\u0000-\u001f\u007f]+/g, '').trim();
    const schemeTest = cleaned.replace(/\s+/g, '');
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(schemeTest) && !/^https?:/i.test(schemeTest)) {
      return '#';
    }
    const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    let url: URL;
    try {
      url = new URL(cleaned, baseOrigin);
    } catch {
      return '#';
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return '#';
    }
    if (url.origin !== baseOrigin) {
      return cleaned;
    }

    if (mergeQuery && typeof window !== 'undefined') {
      const existing = new URLSearchParams(window.location.search);
      existing.forEach((value, key) => {
        if (!url.searchParams.has(key)) {
          url.searchParams.set(key, value);
        }
      });
    }

    if (query) {
      for (const [key, val] of Object.entries(query)) {
        if (val === null || val === undefined) {
          url.searchParams.delete(key);
        } else {
          url.searchParams.set(key, String(val));
        }
      }
    }

    return `${url.pathname}${url.search}${url.hash}`;
  }

  /**
   * Navigates to `to`, running `canDeactivate`, `canActivate`, and `resolve` before updating browser history.
   */
  public async navigate(to: RegisteredRoutePath, optionsOrReplace: boolean | NavigateOptions = false) {
    if (typeof window === 'undefined') return;

    const options: NavigateOptions =
      typeof optionsOrReplace === 'boolean' ? { replace: optionsOrReplace } : optionsOrReplace;

    let checkUrl: URL;
    try {
      checkUrl = new URL(to, window.location.origin);
    } catch {
      return;
    }
    if (checkUrl.origin !== window.location.origin) {
      return;
    }

    const targetUrl =
      options.query || options.mergeQuery
        ? this.buildUrl(to, options.query, options.mergeQuery)
        : to;

    const currentFull = window.location.pathname + window.location.search + window.location.hash;
    const isSameUrl = targetUrl === currentFull;
    if (isSameUrl && this.errorRef() === null) return;

    const navId = ++this.navigationId;
    const outcome = await this.runDeactivateGuards(navId);
    if (navId !== this.navigationId || !outcome.allow) return;

    if (outcome.redirectTo) {
      await this.resolveLocation({
        targetUrl: outcome.redirectTo,
        historyMode: 'replace',
        scrollToTop: true,
        navId,
        redirectDepth: 1
      });
      return;
    }

    await this.resolveLocation({
      targetUrl,
      historyMode: options.replace ? 'replace' : 'push',
      scrollToTop: true,
      navId
    });
  }

  private async resolveLocation(options?: {
    targetUrl?: string;
    historyMode?: 'push' | 'replace' | 'none';
    scrollToTop?: boolean;
    navId?: number;
    redirectDepth?: number;
  }) {
    if (typeof window === 'undefined') return;

    const navId = options?.navId ?? ++this.navigationId;
    const redirectDepth = options?.redirectDepth ?? 0;
    if (redirectDepth > MAX_REDIRECT_DEPTH) {
      this.loadingRef.set(false);
      this.errorRef.set(new Error('[yaffa/router] Redirect loop detected'));
      return;
    }

    const historyMode = options?.historyMode ?? 'none';
    const scrollToTop = options?.scrollToTop ?? false;

    let url: URL;
    try {
      url = options?.targetUrl
        ? new URL(options.targetUrl, window.location.origin)
        : new URL(window.location.href);
    } catch (err) {
      this.loadingRef.set(false);
      this.errorRef.set(err);
      return;
    }
    if (url.origin !== window.location.origin) {
      this.loadingRef.set(false);
      return;
    }
    const pathname = url.pathname;
    const query = Object.fromEntries(url.searchParams.entries());
    const chain = this.matchRouteTree(pathname, this.routes);

    if (!chain || chain.length === 0) {
      this.loadingRef.set(false);
      if (typeof process === 'undefined' || process.env?.NODE_ENV !== 'production') {
        console.warn(`[yaffa/router] No route matched "${pathname}".`);
      }
      return;
    }

    const redirectLevel = chain.find(lvl => Boolean(lvl.route.redirectTo));
    if (redirectLevel && redirectLevel.route.redirectTo) {
      const target = redirectLevel.route.redirectTo.replace(
        /:([a-zA-Z0-9_]+)/g,
        (_, key) => encodeURIComponent(redirectLevel.params[key] ?? '')
      );
      if (target === pathname + url.search) return;
      await this.resolveLocation({
        targetUrl: target,
        historyMode: historyMode === 'push' ? 'push' : 'replace',
        scrollToTop,
        navId,
        redirectDepth: redirectDepth + 1
      });
      return;
    }

    const mergedParams = chain.reduce((acc, lvl) => ({ ...acc, ...lvl.params }), {});
    const snapshot: RouteSnapshot = { path: pathname, params: mergedParams, query, data: {} };

    const hasAsyncWork = chain.some(
      lvl => Boolean(lvl.route.canActivate || lvl.route.loadComponent || lvl.route.loadModule || lvl.route.resolve)
    );
    if (hasAsyncWork) {
      this.loadingRef.set(true);
      this.errorRef.set(null);
    }

    try {
      // 1. Run canActivate guards BEFORE swapping outlets to loadingComponent
      for (const level of chain) {
        if (level.route.canActivate) {
          const verdict = await level.route.canActivate(snapshot);
          if (navId !== this.navigationId) return;
          if (verdict === false) {
            this.loadingRef.set(false);
            return;
          }
          if (typeof verdict === 'string') {
            this.loadingRef.set(false);
            await this.resolveLocation({
              targetUrl: verdict,
              historyMode: historyMode === 'push' ? 'push' : 'replace',
              scrollToTop,
              navId,
              redirectDepth: redirectDepth + 1
            });
            return;
          }
        }
      }

      // 2. Render loadingComponent placeholders while loaders/resolvers execute
      const componentLevels = chain.filter(
        lvl => Boolean(lvl.route.component || lvl.route.loadComponent || lvl.route.loadingComponent)
      );
      componentLevels.forEach((lvl, depth) => {
        if (lvl.route.loadingComponent) {
          this.renderTagIntoDepth(depth, lvl.route.loadingComponent, {});
        }
      });

      // 3. Load lazy components and run data resolvers
      for (const level of chain) {
        if (level.route.loadComponent) {
          const loaded = await level.route.loadComponent();
          if (navId !== this.navigationId) return;
          if (!level.route.component && loaded) {
            if (typeof loaded === 'function' || typeof loaded === 'string') {
              level.route.component = loaded as Constructor | string;
            } else if (typeof loaded === 'object' && 'default' in (loaded as Record<string, unknown>)) {
              level.route.component = (loaded as { default: Constructor | string }).default;
            }
          }
        }
        if (level.route.resolve) {
          const entries = Object.entries(level.route.resolve);
          const resolvedEntries = await Promise.all(
            entries.map(async ([key, resolver]) => [key, await resolver(snapshot)] as const)
          );
          if (navId !== this.navigationId) return;
          const resolvedData: Record<string, unknown> = {};
          for (const [key, val] of resolvedEntries) {
            resolvedData[key] = val;
          }
          snapshot.data = { ...snapshot.data, ...resolvedData };
        }
      }

      // 4. Load lazy modules inside the same try/catch so loading/error boundaries apply
      const lazyIdxInChain = chain.findIndex(lvl => lvl.route.loadModule && !lvl.route.children);
      const lazyLevel = lazyIdxInChain !== -1 ? chain[lazyIdxInChain] : undefined;
      if (lazyLevel && lazyLevel.route.loadModule) {
        const loaded = await lazyLevel.route.loadModule();
        if (navId !== this.navigationId) return;
        let ModOrWrapper: Constructor | ModuleWithProviders | undefined;
        if (typeof loaded === 'function' && (loaded as ModuleConstructor).__moduleMeta) {
          ModOrWrapper = loaded as Constructor;
        } else if (typeof loaded === 'object' && loaded !== null) {
          const rec = loaded as Record<string, unknown>;
          const directWrapper = loaded as Partial<ModuleWithProviders>;
          if (directWrapper.ngModule && directWrapper.basePath !== undefined) {
            ModOrWrapper = directWrapper as ModuleWithProviders;
          } else {
            ModOrWrapper =
              (rec.default as Constructor | ModuleWithProviders | undefined) ||
              (Object.values(rec).find((exp: unknown) => {
                if (typeof exp === 'function') {
                  return Boolean((exp as ModuleConstructor).__moduleMeta);
                }
                if (typeof exp === 'object' && exp !== null) {
                  const candidate = exp as Partial<ModuleWithProviders>;
                  return Boolean(candidate.ngModule && candidate.basePath !== undefined);
                }
                return false;
              }) as Constructor | ModuleWithProviders | undefined);
          }
        }

        if (ModOrWrapper) {
          const rawMod = 'ngModule' in ModOrWrapper ? ModOrWrapper.ngModule : ModOrWrapper;
          const extraBase = 'ngModule' in ModOrWrapper ? ModOrWrapper.basePath || '' : '';
          const prefix = this.joinPaths(lazyLevel.route.path, extraBase);
          const subMeta = (rawMod as ModuleConstructor).__moduleMeta;

          if (subMeta) {
            const prefixedRoutes = prefixRoutes(subMeta.routes || [], prefix);
            registerModule(ModOrWrapper, '', { registerRoutes: false });
            const ownerList =
              lazyIdxInChain > 0 && chain[lazyIdxInChain - 1].route.children
                ? chain[lazyIdxInChain - 1].route.children!
                : this.routes;
            const lazyIdx = ownerList.indexOf(lazyLevel.route);
            if (lazyIdx !== -1) {
              ownerList.splice(lazyIdx, 1, ...prefixedRoutes);
            } else {
              ownerList.push(...prefixedRoutes);
            }
            lazyLevel.route.loadModule = undefined;
            await this.resolveLocation({ ...options, navId, redirectDepth: redirectDepth + 1 });
            return;
          }
        }
      }
    } catch (err: unknown) {
      if (navId !== this.navigationId) return;
      this.loadingRef.set(false);
      this.errorRef.set(err);
      for (let d = chain.length - 1; d >= 0; d--) {
        if (chain[d].route.errorComponent) {
          let depth = 0;
          for (let i = 0; i < d; i++) {
            if (chain[i].route.component || chain[i].route.loadComponent || chain[i].route.loadingComponent) {
              depth++;
            }
          }
          this.renderTagIntoDepth(depth, chain[d].route.errorComponent!, { error: err });
          return;
        }
      }
      throw err;
    }

    this.loadingRef.set(false);
    this.errorRef.set(null);

    if (historyMode === 'push' && options?.targetUrl) {
      window.history.pushState({}, '', options.targetUrl);
    } else if (historyMode === 'replace' && options?.targetUrl) {
      window.history.replaceState({}, '', options.targetUrl);
    }
    this.lastCommittedUrl = window.location.pathname + window.location.search + window.location.hash;

    this.current = snapshot;
    this.activeChain = chain;
    this.renderedChain = chain.filter(lvl => Boolean(lvl.route.component));
    recordDevToolsEvent({
      type: 'route',
      label: this.lastCommittedUrl,
      detail: { url: this.lastCommittedUrl, params: snapshot.params, query: snapshot.query },
    });

    const titleLevel = [...chain].reverse().find(lvl => Boolean(lvl.route.title));
    if (titleLevel?.route.title && typeof document !== 'undefined') {
      document.title = titleLevel.route.title;
    }

    this.links.forEach(link => link.syncActive(pathname));
    const sortedOutlets = Array.from(this.outlets).sort((a, b) => a.depth - b.depth);
    sortedOutlets.forEach(outlet => {
      if (this.outlets.has(outlet)) {
        this.renderOutlet(outlet);
      }
    });
    this.listeners.forEach(listener => listener(this.current));

    if (scrollToTop && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  }

  private matchRouteTree(
    pathname: string,
    routes: Route[],
    parentPath = ''
  ): MatchedRouteLevel[] | null {
    for (const route of routes) {
      if (route.path === '*') continue;

      const fullPattern = this.joinPaths(parentPath, route.path);
      const hasChildren = Boolean(route.children && route.children.length > 0);
      const isLazyModule = Boolean(route.loadModule);
      const isPrefixMatch =
        hasChildren || isLazyModule || route.pathMatch === 'prefix';

      const cacheKey = `${fullPattern}|${isPrefixMatch ? 'p' : 'e'}`;
      let perRoute = this.compiledRouteCache.get(route);
      if (!perRoute) {
        perRoute = new Map();
        this.compiledRouteCache.set(route, perRoute);
      }
      let compiled = perRoute.get(cacheKey);
      if (!compiled) {
        const paramNames: string[] = [];
        const escapedPattern = fullPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regexStr = escapedPattern.replace(/:([a-zA-Z0-9_]+)/g, (_, name) => {
          paramNames.push(name);
          return '([^/]+)';
        });
        const normalizedPattern = regexStr === '/' ? '/' : regexStr.replace(/\/$/, '');
        const pattern =
          normalizedPattern === '/'
            ? isPrefixMatch
              ? '^/.*$'
              : '^/$'
            : `^${normalizedPattern}${isPrefixMatch ? '(?:/.*)?$' : '/?$'}`;
        compiled = { regex: new RegExp(pattern), paramNames };
        perRoute.set(cacheKey, compiled);
      }
      const { paramNames } = compiled;
      const match = pathname.match(compiled.regex);

      if (match) {
        const params: Record<string, string> = {};
        paramNames.forEach((name, idx) => {
          params[name] = safeDecodeURIComponent(match[idx + 1]);
        });

        const currentLevel: MatchedRouteLevel = { route, params };

        if (hasChildren) {
          const childChain = this.matchRouteTree(pathname, route.children!, fullPattern);
          if (childChain) {
            return [currentLevel, ...childChain];
          }
        } else {
          return [currentLevel];
        }
      }
    }

    const wildcard = routes.find(r => r.path === '*');
    return wildcard ? [{ route: wildcard, params: {} }] : null;
  }

  private assignRouteProps(el: Element, values: Record<string, unknown>) {
    const proto = Object.getPrototypeOf(el);
    const target = el as unknown as Record<string, unknown>;
    for (const [key, val] of Object.entries(values)) {
      if (FORBIDDEN_ROUTE_PROPS.has(key)) continue;
      if (PROTECTED_ELEMENT_PROPS.has(key) || /^on[a-z]/i.test(key)) {
        const desc = Object.getOwnPropertyDescriptor(proto, key);
        if (!desc?.set) continue;
      }
      target[key] = val;
    }
  }

  private renderOutlet(outlet: RouterOutlet) {
    const level = this.renderedChain[outlet.depth];
    const comp = level?.route.component;
    const tag = typeof comp === 'function' ? (comp as ComponentConstructor).__selector : comp;

    if (!tag) {
      outlet.innerHTML = '';
      outlet.currentTag = '';
      return;
    }

    const routeProps = { ...(this.current.data || {}), ...this.current.params };

    if (outlet.currentTag === tag && outlet.firstElementChild) {
      this.assignRouteProps(outlet.firstElementChild, routeProps);
      return;
    }

    const el = document.createElement(tag);
    this.assignRouteProps(el, routeProps);
    outlet.innerHTML = '';
    outlet.appendChild(el);
    outlet.currentTag = tag;
  }

  private renderTagIntoDepth(depth: number, comp: Constructor | string, props: Record<string, unknown>) {
    const tag = typeof comp === 'function' ? (comp as ComponentConstructor).__selector : comp;
    if (!tag) return;
    for (const outlet of this.outlets) {
      if (outlet.depth === depth) {
        const el = document.createElement(tag);
        this.assignRouteProps(el, props);
        outlet.innerHTML = '';
        outlet.appendChild(el);
        outlet.currentTag = tag;
      }
    }
  }

  /**
   * Prefetches any lazy `loadComponent` or `loadModule` chunks matching `path`
   * (used by `<router-link prefetch="hover">`).
   */
  public async prefetch(path: string): Promise<void> {
    const cleanPath = (path || '/').split('?')[0].split('#')[0];
    const matched = this.matchRouteTree(cleanPath, this.routes);
    if (!matched) return;
    for (const level of matched) {
      const route = level.route;
      if (this.prefetchedRoutes.has(route)) continue;
      if (route.loadComponent && !route.component) {
        const p = Promise.resolve()
          .then(() => route.loadComponent!())
          .then(loaded => {
            if (typeof loaded === 'function' || typeof loaded === 'string') {
              route.component = loaded as Constructor | string;
            } else if (loaded && typeof loaded === 'object' && 'default' in loaded) {
              route.component = (loaded as { default: Constructor | string }).default;
            }
          })
          .catch(() => {
            this.prefetchedRoutes.delete(route);
          });
        this.prefetchedRoutes.set(route, p);
        await p;
      } else if (route.loadModule) {
        const p = Promise.resolve()
          .then(() => route.loadModule!())
          .then(() => undefined)
          .catch(() => {
            this.prefetchedRoutes.delete(route);
          });
        this.prefetchedRoutes.set(route, p);
        await p;
      }
    }
  }
}
