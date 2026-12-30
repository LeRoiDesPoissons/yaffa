import { registerDirective } from './directive-registry';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function collectFocusable(root: HTMLElement): HTMLElement[] {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(el => {
    if (el.hasAttribute('hidden')) return false;
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

/**
 * Built-in `use:clickOutside="handler"` directive.
 * Invokes `handler(event)` when a pointer click occurs outside the host element (Shadow DOM aware via `composedPath()`).
 */
registerDirective<((event: MouseEvent) => void) | undefined>('clickOutside', (el, initialHandler) => {
  if (typeof document === 'undefined') return;
  let handler = initialHandler;
  const onDocClick = (event: MouseEvent) => {
    if (typeof handler !== 'function' || !el.isConnected) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const inside = path.length > 0 ? path.includes(el) : el.contains(event.target as Node);
    if (!inside) {
      handler(event);
    }
  };
  document.addEventListener('click', onDocClick, true);
  return {
    update: next => {
      handler = next;
    },
    unmount: () => {
      document.removeEventListener('click', onDocClick, true);
    }
  };
});

/**
 * Built-in `use:autofocus` directive.
 * Focuses the element on mount (or when its bound value transitions to truthy).
 */
registerDirective<boolean | undefined>('autofocus', (el, initialValue) => {
  let destroyed = false;
  let lastActive = false;

  const maybeFocus = (val: boolean | undefined) => {
    const active = val !== false;
    if (active && !lastActive) {
      queueMicrotask(() => {
        if (!destroyed && el.isConnected && typeof el.focus === 'function') {
          el.focus();
        }
      });
    }
    lastActive = active;
  };

  maybeFocus(initialValue);

  return {
    update: next => {
      maybeFocus(next);
    },
    unmount: () => {
      destroyed = true;
    }
  };
});

/**
 * Built-in `use:trapFocus="isActive"` directive.
 * Traps `Tab` / `Shift+Tab` keyboard focus inside the element while active.
 */
registerDirective<boolean | undefined>('trapFocus', (el, initialActive) => {
  let active = initialActive !== false;
  const onKeyDown = (event: KeyboardEvent) => {
    if (!active || event.key !== 'Tab') return;
    const focusables = collectFocusable(el);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const root = el.getRootNode() as Document | ShadowRoot;
    const current = (root && 'activeElement' in root ? root.activeElement : document.activeElement) as HTMLElement | null;
    if (!current || !focusables.includes(current)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && current === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    }
  };
  el.addEventListener('keydown', onKeyDown);
  return {
    update: next => {
      active = next !== false;
    },
    unmount: () => {
      el.removeEventListener('keydown', onKeyDown);
    }
  };
});

/**
 * Built-in `use:tooltip="'Help text'"` directive.
 * Renders a floating tooltip attached to `document.body` so it escapes Shadow DOM and `overflow: hidden`.
 */
registerDirective<string | undefined>('tooltip', (el, initialText) => {
  if (typeof document === 'undefined') return;
  let text = initialText ?? '';
  let tipEl: HTMLDivElement | null = null;

  const onEscapeOrScroll = (e: Event) => {
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
    hide();
  };

  const show = () => {
    if (!text || !el.isConnected) return;
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.setAttribute('role', 'tooltip');
      tipEl.style.position = 'fixed';
      tipEl.style.zIndex = '99999';
      tipEl.style.pointerEvents = 'none';
      tipEl.style.padding = '4px 8px';
      tipEl.style.borderRadius = '4px';
      tipEl.style.fontSize = '12px';
      tipEl.style.background = '#1e293b';
      tipEl.style.color = '#ffffff';
      tipEl.style.boxShadow = '0 2px 8px rgba(0,0,0,0.2)';
      document.body.appendChild(tipEl);
      document.addEventListener('keydown', onEscapeOrScroll);
      window.addEventListener('scroll', onEscapeOrScroll, true);
    }
    tipEl.textContent = text;
    const rect = el.getBoundingClientRect();
    tipEl.style.top = `${Math.max(4, rect.top - 30)}px`;
    tipEl.style.left = `${Math.max(4, rect.left + rect.width / 2)}px`;
    tipEl.style.transform = 'translateX(-50%)';
  };

  const hide = () => {
    if (tipEl) {
      tipEl.remove();
      tipEl = null;
      document.removeEventListener('keydown', onEscapeOrScroll);
      window.removeEventListener('scroll', onEscapeOrScroll, true);
    }
  };

  el.addEventListener('mouseenter', show);
  el.addEventListener('focus', show);
  el.addEventListener('mouseleave', hide);
  el.addEventListener('blur', hide);

  return {
    update: next => {
      text = next ?? '';
      if (tipEl) {
        if (text) tipEl.textContent = text;
        else hide();
      }
    },
    unmount: () => {
      hide();
      el.removeEventListener('mouseenter', show);
      el.removeEventListener('focus', show);
      el.removeEventListener('mouseleave', hide);
      el.removeEventListener('blur', hide);
    }
  };
});

export interface IntersectionDirectiveConfig {
  onIntersect: (entry: IntersectionObserverEntry) => void;
  options?: IntersectionObserverInit;
}

/**
 * Built-in `use:intersectionObserver="handler"` directive.
 * Observes element visibility via `IntersectionObserver`.
 */
registerDirective<((entry: IntersectionObserverEntry) => void) | IntersectionDirectiveConfig | undefined>(
  'intersectionObserver',
  (el, initialConfig) => {
    if (typeof IntersectionObserver === 'undefined') return;
    let config = initialConfig;
    let currentOptionsKey = '';
    let currentRoot: Element | Document | null | undefined;
    let observer: IntersectionObserver | null = null;

    const getOptions = (cfg: typeof config) =>
      typeof cfg === 'object' && cfg ? cfg.options : undefined;

    const optionsKey = (opts?: IntersectionObserverInit) => {
      if (!opts) return '';
      return JSON.stringify({ threshold: opts.threshold, rootMargin: opts.rootMargin });
    };

    const ensureObserver = () => {
      const opts = getOptions(config);
      const nextKey = optionsKey(opts);
      const nextRoot = opts?.root;
      if (observer && nextKey === currentOptionsKey && nextRoot === currentRoot) return;
      observer?.disconnect();
      currentOptionsKey = nextKey;
      currentRoot = nextRoot;
      observer = new IntersectionObserver(entries => {
        const cb = typeof config === 'function' ? config : config?.onIntersect;
        if (typeof cb === 'function') {
          for (const entry of entries) cb(entry);
        }
      }, opts);
      observer.observe(el);
    };

    ensureObserver();

    return {
      update: next => {
        config = next;
        ensureObserver();
      },
      unmount: () => {
        observer?.disconnect();
        observer = null;
      }
    };
  }
);
