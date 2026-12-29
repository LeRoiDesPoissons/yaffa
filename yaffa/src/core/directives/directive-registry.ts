import { ActiveDirectiveHandle, DirectiveConstructor, DirectiveFn } from './types';

type RegisteredDirective =
  | { kind: 'fn'; fn: DirectiveFn<any> }
  | { kind: 'class'; ctor: DirectiveConstructor<any> };

/**
 * Global registry for Yaffa element directives (`use:<name>`).
 */
class DirectiveRegistry {
  private directives = new Map<string, RegisteredDirective>();

  public registerFn<T = unknown>(name: string, fn: DirectiveFn<T>): void {
    this.directives.set(name, { kind: 'fn', fn });
  }

  public registerClass<T = unknown>(name: string, ctor: DirectiveConstructor<T>): void {
    this.directives.set(name, { kind: 'class', ctor });
  }

  public has(name: string): boolean {
    return this.directives.has(name);
  }

  public getNames(): string[] {
    return Array.from(this.directives.keys());
  }

  public mount(name: string, el: HTMLElement, initialValue: unknown): ActiveDirectiveHandle {
    const entry = this.directives.get(name);
    if (!entry) {
      return { update: () => {}, destroy: () => {} };
    }

    if (entry.kind === 'fn') {
      let currentVal = initialValue;
      const res = entry.fn(el, initialValue);
      if (typeof res === 'function') {
        return {
          update: () => {},
          destroy: res
        };
      }
      if (res && typeof res === 'object') {
        return {
          update: (nextVal: unknown) => {
            if (!Object.is(currentVal, nextVal)) {
              currentVal = nextVal;
              res.update?.(nextVal);
            }
          },
          destroy: () => res.unmount?.()
        };
      }
      return { update: () => {}, destroy: () => {} };
    }

    const instance = new entry.ctor();
    let currentVal = initialValue;
    const mountCleanup = instance.onMount?.(el, initialValue);
    return {
      update: (nextVal: unknown) => {
        if (!Object.is(currentVal, nextVal)) {
          currentVal = nextVal;
          instance.onUpdate?.(el, nextVal);
        }
      },
      destroy: () => {
        if (typeof mountCleanup === 'function') mountCleanup();
        instance.onUnmount?.(el);
      }
    };
  }
}

export const directiveRegistry = new DirectiveRegistry();

/**
 * Registers a functional directive usable in templates as `use:<name>="expr"`.
 */
export function registerDirective<T = unknown>(name: string, fn: DirectiveFn<T>): void {
  directiveRegistry.registerFn(name, fn);
}
