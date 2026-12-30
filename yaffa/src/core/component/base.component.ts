import { Emitter } from "./helpers/emitter";
import { directiveRegistry } from "../directives/directive-registry";
import { ActiveDirectiveHandle } from "../directives/types";
import { applySharedStyles, unregisterSharedStylesRoot } from "../styles/shared-styles";
import { YAFFA_ERROR_EVENT, YaffaErrorEventDetail } from "../boundaries/error-boundary";
import { DIContainer, Injector } from "../di";
import type { Provider, ProviderToken } from "../di/types";
import { hmrRegistry } from "./hmr";
import { recordRender } from "../devtools/profiler";
import { cleanupSubscriber, notifySubscribers, reactiveContext, setSubscribersEmptyHook, Subscriber, trackSubscriber } from "../reactivity/reactive-context";
import { effect } from "../reactivity/effect";
import { resource } from "../reactivity/resource";
import type { ResourceState } from "../reactivity/types";
import { scheduleUpdate } from "./scheduler";
import { KeyedPoolEntry, OnMount, OnUnmount, OnChanges, SimpleChange } from "./types";
import type { HostBindingEntry } from "./decorators/reflect.decorator";

const IS_REACTIVE_PROXY = Symbol('yaffa.isReactiveProxy');
const NON_REACTIVE_MARKER = Symbol.for('yaffa.nonReactive');
const ITERATE_KEY = Symbol('yaffa.iterate');
const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

const parentInjectorStack: DIContainer[] = [];

interface ComponentInternal extends BaseComponent {
  __watchers?: Map<string, string[]>;
  __hostBindings?: HostBindingEntry[];
  __hostListeners?: Array<{ eventName: string; methodKey: string }>;
  __inputProps?: Set<string>;
  __errorBoundaryMethod?: string;
  [key: string]: unknown;
}

function isNonReactiveObject(val: object): boolean {
  if (IS_REACTIVE_PROXY in val) return true;
  if (NON_REACTIVE_MARKER in val) return true;
  if (Object.isFrozen(val)) return true;
  if (
    val instanceof Emitter ||
    val instanceof Node ||
    val instanceof Map ||
    val instanceof Set ||
    val instanceof WeakMap ||
    val instanceof WeakSet ||
    val instanceof Date ||
    val instanceof RegExp ||
    val instanceof Promise ||
    val instanceof Error ||
    val instanceof ArrayBuffer ||
    ArrayBuffer.isView(val)
  ) {
    return true;
  }
  if (typeof WebSocket !== 'undefined' && val instanceof WebSocket) return true;
  if (typeof URL !== 'undefined' && val instanceof URL) return true;
  if (typeof URLSearchParams !== 'undefined' && val instanceof URLSearchParams) return true;
  if (typeof FormData !== 'undefined' && val instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && val instanceof Blob) return true;
  if (typeof AbortController !== 'undefined' && val instanceof AbortController) return true;
  if (typeof AbortSignal !== 'undefined' && val instanceof AbortSignal) return true;

  const rec = val as Record<string, unknown>;
  if ('_validators' in rec && typeof rec.setValue === 'function') return true;
  if ('controls' in rec && typeof rec.markAllAsTouched === 'function') return true;
  if (typeof rec.getState === 'function' && typeof rec.dispatch === 'function') return true;
  if (typeof rec.request === 'function' && typeof rec.invalidateCache === 'function') return true;
  if (typeof rec.get === 'function' && typeof rec.post === 'function' && typeof rec.scope === 'function') return true;
  if (typeof rec.send === 'function' && typeof rec.on === 'function' && typeof rec.scope === 'function') return true;
  if (typeof rec.navigate === 'function' && typeof rec.registerOutlet === 'function') return true;
  if (typeof rec.getParam === 'function' && typeof rec.getQuery === 'function') return true;

  return false;
}

function findPropertyDescriptor(obj: object, prop: PropertyKey): { owner: object; desc: PropertyDescriptor } | undefined {
  let cursor: object | null = obj;
  while (cursor) {
    const desc = Object.getOwnPropertyDescriptor(cursor, prop);
    if (desc) return { owner: cursor, desc };
    cursor = Object.getPrototypeOf(cursor);
  }
  return undefined;
}

let nativeDomProtos: Set<object> | null = null;
function getNativeDomProtos(): Set<object> {
  if (nativeDomProtos) return nativeDomProtos;
  nativeDomProtos = new Set<object>();
  if (typeof HTMLElement !== 'undefined') {
    let cursor: object | null = SafeHTMLElement.prototype;
    while (cursor) {
      nativeDomProtos.add(cursor);
      cursor = Object.getPrototypeOf(cursor);
    }
  }
  return nativeDomProtos;
}

function isNativeDomOwner(owner: object): boolean {
  if (typeof HTMLElement === 'undefined') return false;
  return getNativeDomProtos().has(owner);
}

function createReactive<T extends object>(
  target: T,
  onMutate: () => void,
  onPropChange?: (prop: string, newVal: unknown, oldVal: unknown) => void,
  cache = new WeakMap<object, object>()
): { proxy: T; triggerProp: (prop: PropertyKey) => void } {
  if (IS_REACTIVE_PROXY in target) {
    return { proxy: target, triggerProp: () => {} };
  }
  const existing = cache.get(target);
  if (existing) {
    return { proxy: existing as T, triggerProp: () => {} };
  }

  const isHostElement = typeof HTMLElement !== 'undefined' && target instanceof HTMLElement;
  const propSubscribers = new Map<PropertyKey, Set<Subscriber>>();
  const boundMethods = new Map<PropertyKey, Function>();

  const track = (prop: PropertyKey) => {
    if (!reactiveContext.current) return;
    let subs = propSubscribers.get(prop);
    if (!subs) {
      subs = new Set();
      propSubscribers.set(prop, subs);
      setSubscribersEmptyHook(subs, () => {
        propSubscribers.delete(prop);
      });
    }
    trackSubscriber(subs);
  };

  const trigger = (prop: PropertyKey) => {
    const subs = propSubscribers.get(prop);
    if (subs && subs.size > 0) {
      notifySubscribers(subs);
    }
  };

  const proxy = new Proxy(target, {
    has(obj, prop) {
      if (prop === IS_REACTIVE_PROXY) return true;
      track(prop);
      return Reflect.has(obj, prop);
    },
    ownKeys(obj) {
      track(ITERATE_KEY);
      return Reflect.ownKeys(obj);
    },
    get(obj, prop, receiver) {
      if (prop === IS_REACTIVE_PROXY) return true;
      track(prop);

      let getReceiver: unknown = receiver;
      let found: { owner: object; desc: PropertyDescriptor } | undefined;
      if (isHostElement && !Object.prototype.hasOwnProperty.call(obj, prop)) {
        found = findPropertyDescriptor(obj, prop);
        if (found && isNativeDomOwner(found.owner)) {
          getReceiver = obj;
        }
      }

      const val = Reflect.get(obj, prop, getReceiver);

      if (isHostElement && typeof val === 'function' && prop !== 'constructor') {
        // Do not `.bind()` signal/resource functions (ref, derived, resource) — binding strips `.set()`, `.update()`, `.peek()`, `.reload()`, etc.
        const fnRec = val as unknown as Record<string, unknown>;
        if (
          typeof fnRec.set === 'function' ||
          typeof fnRec.update === 'function' ||
          typeof fnRec.peek === 'function' ||
          typeof fnRec.reload === 'function'
        ) {
          return val;
        }
        const cached = boundMethods.get(prop);
        if (cached && (cached as unknown as { __raw?: Function }).__raw === val) return cached;
        if (!found) found = findPropertyDescriptor(obj, prop);
        const bindTarget =
          found && isNativeDomOwner(found.owner) && !Object.prototype.hasOwnProperty.call(BaseComponent.prototype, prop)
            ? obj
            : proxy;
        const bound = val.bind(bindTarget) as Function & { __raw?: Function };
        bound.__raw = val;
        boundMethods.set(prop, bound);
        return bound;
      }

      if (typeof val === 'object' && val !== null && !isNonReactiveObject(val)) {
        const ownDesc = Object.getOwnPropertyDescriptor(obj, prop);
        if (ownDesc && !ownDesc.configurable && !ownDesc.writable) {
          return val;
        }
        return createReactive(val, onMutate, undefined, cache).proxy;
      }
      return val;
    },
    set(obj, prop, value, receiver) {
      const hadKey = Object.prototype.hasOwnProperty.call(obj, prop);
      const prevLen = Array.isArray(obj) ? obj.length : -1;
      const oldVal = Reflect.get(obj, prop, obj);
      const isHostInputProp =
        isHostElement &&
        typeof prop === 'string' &&
        Boolean((obj as unknown as ComponentInternal).__inputProps?.has(prop));

      let setReceiver: unknown = receiver;
      if (isHostElement) {
        const found = findPropertyDescriptor(obj, prop);
        if (found && isNativeDomOwner(found.owner)) {
          setReceiver = obj;
        }
      }
      const result = Reflect.set(obj, prop, value, setReceiver);
      boundMethods.delete(prop);
      if (!hadKey && result) {
        trigger(ITERATE_KEY);
      }
      if (!Object.is(oldVal, value)) {
        if (onPropChange && typeof prop === 'string' && !isHostInputProp) {
          onPropChange(prop, value, oldVal);
        }
        // @Prop/@Model setters already call __recordInputChange -> __triggerProp(prop)
        if (!isHostInputProp) {
          trigger(prop);
        }
        if (Array.isArray(obj) && obj.length !== prevLen) {
          trigger('length');
        }
        onMutate();
      } else if (Array.isArray(obj) && obj.length !== prevLen) {
        trigger('length');
        onMutate();
      }
      return result;
    },
    deleteProperty(obj, prop) {
      const hadKey = Object.prototype.hasOwnProperty.call(obj, prop);
      const oldVal = Reflect.get(obj, prop, obj);
      const prevLen = Array.isArray(obj) ? obj.length : -1;
      const result = Reflect.deleteProperty(obj, prop);
      if (hadKey && result) {
        boundMethods.delete(prop);
        if (onPropChange && typeof prop === 'string') {
          onPropChange(prop, undefined, oldVal);
        }
        trigger(prop);
        trigger(ITERATE_KEY);
        if (Array.isArray(obj) && obj.length !== prevLen) {
          trigger('length');
        }
        onMutate();
      }
      return result;
    }
  });

  cache.set(target, proxy);
  return { proxy, triggerProp: trigger };
}

/**
 * Abstract base Web Component class extended automatically by all `@Component()` classes.
 * Manages open Shadow DOM attachment, deep Proxy reactivity, microtask-batched updates,
 * host bindings (`@Reflect`), host listeners (`@On`), and `OnChanges`/`OnMount`/`OnUnmount` lifecycle hooks.
 */
export abstract class BaseComponent extends SafeHTMLElement {
  public __proxy: this;
  public __root: ShadowRoot;
  public __refs: Record<string, HTMLElement | undefined> = {};
  public __injector?: DIContainer;
  public __componentSheet: CSSStyleSheet | null = null;
  public __triggerUpdate: Subscriber;
  public __keyedPools = new Map<string, Map<unknown, KeyedPoolEntry>>();
  private __triggerProp: (prop: PropertyKey) => void;
  private __pendingChanges: Record<string, SimpleChange> = {};
  private __isInitialized = false;
  private __isMounted = false;
  private __cleanups: Array<() => void> = [];
  private __mountCleanups: Array<() => void> = [];
  private __resources = new Set<{ abort: () => void }>();
  private __boundUpdate: () => void;

  constructor() {
    super();
    this.__root =
      typeof this.attachShadow === 'function'
        ? this.attachShadow({ mode: 'open' })
        : ({ innerHTML: '', adoptedStyleSheets: [] } as unknown as ShadowRoot);

    const ctorProviders = (this.constructor as unknown as { __providers?: Provider[] }).__providers;
    if (ctorProviders && ctorProviders.length > 0) {
      this.__initScopedInjector(ctorProviders);
    }

    this.__boundUpdate = () => this.__runUpdateCycle();
    const trigger: Subscriber = () => scheduleUpdate(this.__boundUpdate);
    trigger.deps = new Set();
    this.__triggerUpdate = trigger;

    const reactive = createReactive(this, this.__triggerUpdate, (prop, newVal, oldVal) => {
      const watchers = (this as unknown as ComponentInternal).__watchers;
      const handlers = watchers?.get(prop);
      if (handlers) {
        const proxyRecord = this.__proxy as unknown as Record<string, unknown>;
        handlers.forEach(method => {
          const fn = proxyRecord[method];
          if (typeof fn === 'function') {
            (fn as (n: unknown, o: unknown) => void).call(this.__proxy, newVal, oldVal);
          }
        });
      }
    });
    this.__proxy = reactive.proxy;
    this.__triggerProp = reactive.triggerProp;
  }

  public __registerCleanup(fn: () => void) {
    this.__cleanups.push(fn);
  }

  public __registerMountCleanup(fn: () => void) {
    this.__mountCleanups.push(fn);
  }

  public __bindEffect(fn: () => void): void {
    const stop = effect(fn);
    this.__registerMountCleanup(stop);
  }

  /**
   * Creates a `resource()` tied to this component's lifecycle, automatically calling
   * `res.abort()` via `AbortController` when the component unmounts.
   */
  public useResource<T>(
    fetcher: (signal: AbortSignal) => Promise<T>,
    immediate = true
  ): ResourceState<T> {
    const res = resource(fetcher, immediate);
    this.__resources.add(res);
    return res;
  }

  /**
   * Initializes a component-scoped child `DIContainer` inheriting from the nearest ancestor
   * component injector (or the root `Injector`) and disposes it automatically on unmount.
   */
  public __initScopedInjector(providers: Provider[]): DIContainer {
    const parent = this.__findParentInjector();
    const scoped = parent.createChild(providers);
    this.__injector = scoped;
    this.__registerCleanup(() => {
      scoped.dispose();
      if (this.__injector === scoped) {
        this.__injector = undefined;
      }
    });
    return scoped;
  }

  /**
   * Resolves a service or `InjectionToken` from this component's scoped injector,
   * walking up the component/Shadow DOM tree to the root `Injector`.
   */
  public inject<T>(token: ProviderToken<T>): T {
    const container = this.__injector ?? this.__findParentInjector();
    return container.resolve(token);
  }

  private __findParentInjector(): DIContainer {
    let cursor: Node | null = this.parentNode;
    while (cursor) {
      if (cursor instanceof BaseComponent && cursor.__injector) {
        return cursor.__injector;
      }
      if ('host' in cursor && (cursor as ShadowRoot).host) {
        cursor = (cursor as ShadowRoot).host;
      } else {
        cursor = cursor.parentNode;
      }
    }
    if (parentInjectorStack.length > 0) {
      return parentInjectorStack[parentInjectorStack.length - 1];
    }
    return Injector;
  }

  public __applyDirective(
    el: HTMLElement,
    name: string,
    initialValue: unknown,
    registerCleanup?: (fn: () => void) => void
  ): ActiveDirectiveHandle {
    const handle = directiveRegistry.mount(name, el, initialValue);
    if (registerCleanup) {
      registerCleanup(() => handle.destroy());
    } else {
      this.__registerMountCleanup(() => handle.destroy());
    }
    return handle;
  }

  public __setupDefer(
    anchor: Comment,
    trigger: string,
    onReady: () => void,
    registerCleanup?: (fn: () => void) => void
  ): void {
    const addCleanup = registerCleanup ?? ((fn: () => void) => this.__registerMountCleanup(fn));
    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      onReady();
    };
    addCleanup(() => {
      done = true;
    });

    const mode = (trigger || 'idle').trim().toLowerCase();
    if (mode === 'viewport') {
      const target = anchor.parentElement || this;
      if (typeof IntersectionObserver !== 'undefined' && target) {
        const obs = new IntersectionObserver(entries => {
          if (entries.some(e => e.isIntersecting)) {
            obs.disconnect();
            fire();
          }
        });
        obs.observe(target);
        addCleanup(() => obs.disconnect());
        return;
      }
      queueMicrotask(fire);
      return;
    }

    if (mode === 'interaction') {
      const target = anchor.parentElement || this;
      const events = ['pointerenter', 'click', 'focusin'] as const;
      const handler = () => {
        events.forEach(ev => target.removeEventListener(ev, handler));
        fire();
      };
      events.forEach(ev => target.addEventListener(ev, handler, { once: true }));
      addCleanup(() => events.forEach(ev => target.removeEventListener(ev, handler)));
      return;
    }

    const ric = (globalThis as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const cic = (globalThis as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === 'function') {
      const id = ric.call(globalThis, fire);
      addCleanup(() => cic?.call(globalThis, id));
    } else {
      const id = setTimeout(fire, 0);
      addCleanup(() => clearTimeout(id));
    }
  }

  public __recordInputChange(prop: string, prev: unknown, current: unknown) {
    this.__pendingChanges[prop] = { prev, current };
    const watchers = (this as unknown as ComponentInternal).__watchers;
    const handlers = watchers?.get(prop);
    if (handlers) {
      const proxyRecord = this.__proxy as unknown as Record<string, unknown>;
      handlers.forEach(method => {
        const fn = proxyRecord[method];
        if (typeof fn === 'function') {
          (fn as (n: unknown, o: unknown) => void).call(this.__proxy, current, prev);
        }
      });
    }
    this.__triggerProp(prop);
    this.__triggerUpdate();
  }

  public __teardownMount() {
    const mountCleanups = this.__mountCleanups.splice(0);
    for (const fn of mountCleanups) {
      try {
        fn();
      } catch {
        // Keep tearing down remaining mount cleanups
      }
    }
    for (const pool of this.__keyedPools.values()) {
      for (const entry of pool.values()) {
        try {
          entry.cleanup?.();
        } catch {
          // Keep tearing down remaining keyed rows
        }
      }
      pool.clear();
    }
    this.__keyedPools.clear();
    this.__refs = {};
  }

  public connectedCallback() {
    const internal = this as unknown as Record<string, unknown>;
    for (const key of Object.keys(this)) {
      const val = internal[key];
      if (val instanceof Emitter) {
        val.host = this;
        val.eventName = key;
      }
    }

    const tag = this.tagName.toLowerCase();
    if (!hmrRegistry.has(tag)) hmrRegistry.set(tag, new Set());
    hmrRegistry.get(tag)!.add(this);

    applySharedStyles(this.__root);

    const ctorProviders = (this.constructor as unknown as { __providers?: Provider[] }).__providers;
    if (ctorProviders && ctorProviders.length > 0 && !this.__injector) {
      this.__initScopedInjector(ctorProviders);
    } else if (this.__injector) {
      this.__injector.setParent(this.__findParentInjector());
    }

    const errorBoundaryMethod = (this as unknown as ComponentInternal).__errorBoundaryMethod;
    if (errorBoundaryMethod) {
      const errListener = (event: Event) => {
        const custom = event as CustomEvent<YaffaErrorEventDetail>;
        if (custom.detail?.source === this) return;
        custom.preventDefault();
        custom.stopPropagation();
        const proxyRecord = this.__proxy as unknown as Record<string, unknown>;
        const fn = proxyRecord[errorBoundaryMethod];
        if (typeof fn === 'function') {
          try {
            (fn as (err: unknown, source?: HTMLElement) => void).call(
              this.__proxy,
              custom.detail?.error,
              custom.detail?.source
            );
          } catch (handlerErr) {
            this.__dispatchComponentError(handlerErr);
          }
        }
      };
      this.addEventListener(YAFFA_ERROR_EVENT, errListener);
      this.__registerCleanup(() => this.removeEventListener(YAFFA_ERROR_EVENT, errListener));
    }

    // Auto-connect any injected Store instances on mount (auto-disconnects on unmount via __registerCleanup)
    for (const key of Object.keys(this)) {
      if (key.startsWith('__')) continue;
      const val = (this as unknown as Record<string, unknown>)[key];
      if (val && typeof val === 'object') {
        const rec = val as Record<string, unknown>;
        if (
          typeof rec.connect === 'function' &&
          typeof rec.dispatch === 'function' &&
          typeof rec.getState === 'function'
        ) {
          (rec.connect as (c: object) => () => void)(this);
        }
      }
    }

    // Register @On() host listeners BEFORE __mount() and onMount() so mount-time child events are caught
    const hostListeners = (this as unknown as ComponentInternal).__hostListeners;
    if (hostListeners) {
      const proxyRecord = this.__proxy as unknown as Record<string, unknown>;
      for (const { eventName, methodKey } of hostListeners) {
        const listener = (event: Event) => {
          const fn = proxyRecord[methodKey];
          if (typeof fn === 'function') {
            (fn as (e: Event) => void).call(this.__proxy, event);
          }
        };
        this.addEventListener(eventName, listener);
        this.__registerCleanup(() => this.removeEventListener(eventName, listener));
      }
    }

    if (!this.__isMounted) {
      const activeInj = this.__injector ?? this.__findParentInjector();
      parentInjectorStack.push(activeInj);
      try {
        this.__mount();
        this.__isMounted = true;
      } catch (err) {
        this.__dispatchComponentError(err);
        return;
      } finally {
        parentInjectorStack.pop();
      }
    }

    try {
      this.__flushChanges();
    } catch (err) {
      this.__dispatchComponentError(err);
      return;
    }

    if (!this.__isInitialized) {
      this.__isInitialized = true;
      try {
        (this.__proxy as Partial<OnMount>).onMount?.();
      } catch (err) {
        this.__dispatchComponentError(err);
        return;
      }
    }

    this.__runReactiveUpdate();
  }

  public disconnectedCallback() {
    const tag = this.tagName.toLowerCase();
    const set = hmrRegistry.get(tag);
    if (set) {
      set.delete(this);
      if (set.size === 0) hmrRegistry.delete(tag);
    }
    unregisterSharedStylesRoot(this.__root);
    cleanupSubscriber(this.__triggerUpdate);

    try {
      (this.__proxy as Partial<OnUnmount>).onUnmount?.();
    } catch {
      // Ensure teardown completes even if onUnmount throws
    }

    for (const res of this.__resources) {
      try {
        res.abort();
      } catch {
        // Keep aborting remaining resources
      }
    }
    this.__resources.clear();

    this.__teardownMount();

    const cleanups = this.__cleanups.splice(0);
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Keep running remaining cleanups
      }
    }

    if (this.__componentSheet && Array.isArray(this.__root.adoptedStyleSheets)) {
      this.__root.adoptedStyleSheets = this.__root.adoptedStyleSheets.filter(
        s => s !== this.__componentSheet
      );
    }
    this.__root.innerHTML = '';
    this.__componentSheet = null;
    this.__isMounted = false;
    this.__isInitialized = false;
  }

  public __runUpdateCycle() {
    if (!this.__isMounted || !this.isConnected) return;
    try {
      this.__flushChanges();
    } catch (err) {
      this.__dispatchComponentError(err);
      return;
    }
    this.__runReactiveUpdate();
  }

  private __dispatchComponentError(error: unknown) {
    if (typeof CustomEvent !== 'undefined') {
      const ev = new CustomEvent<YaffaErrorEventDetail>(YAFFA_ERROR_EVENT, {
        detail: { error, source: this },
        bubbles: true,
        composed: true,
        cancelable: true
      });
      const notPrevented = this.dispatchEvent(ev);
      if (!notPrevented) return;
    }
    throw error;
  }

  private __runReactiveUpdate() {
    cleanupSubscriber(this.__triggerUpdate);
    const start = typeof performance !== 'undefined' ? performance.now() : 0;
    const activeInj = this.__injector ?? this.__findParentInjector();
    parentInjectorStack.push(activeInj);
    try {
      reactiveContext.runWith(this.__triggerUpdate, () => {
        this.__applyHostBindings();
        this.__update();
      });
      if (typeof performance !== 'undefined') {
        recordRender(this.tagName.toLowerCase(), performance.now() - start);
      }
    } catch (err) {
      this.__dispatchComponentError(err);
    } finally {
      parentInjectorStack.pop();
    }
  }

  private __applyHostBindings() {
    const bindings = (this as unknown as ComponentInternal).__hostBindings;
    if (!bindings) return;
    const proxyRecord = this.__proxy as unknown as Record<string, unknown>;
    const hostRecord = this as unknown as Record<string, unknown>;

    for (const { propKey, hostTarget } of bindings) {
      const value = proxyRecord[propKey];
      if (hostTarget.startsWith('class.')) {
        this.classList.toggle(hostTarget.slice(6), Boolean(value));
      } else if (hostTarget.startsWith('attr.')) {
        const attrName = hostTarget.slice(5);
        if (value === null || value === undefined || value === false) {
          this.removeAttribute(attrName);
        } else {
          this.setAttribute(attrName, value === true ? '' : String(value));
        }
      } else if (hostTarget.startsWith('style.')) {
        const styleProp = hostTarget.slice(6);
        const normalized = value == null ? '' : String(value);
        if (styleProp.includes('-')) {
          this.style.setProperty(styleProp, normalized);
        } else {
          (this.style as unknown as Record<string, string>)[styleProp] = normalized;
        }
      } else {
        hostRecord[hostTarget] = value;
      }
    }
  }

  private __flushChanges() {
    if (Object.keys(this.__pendingChanges).length > 0) {
      const changes = this.__pendingChanges;
      this.__pendingChanges = {};
      (this.__proxy as Partial<OnChanges>).onChanges?.(changes);
    }
  }

  abstract __mount(): void;
  abstract __update(): void;
}
