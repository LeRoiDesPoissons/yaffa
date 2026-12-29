interface ViewChildHost {
  __refs?: Record<string, HTMLElement | undefined>;
}

/**
 * Binds a component property to a template reference (`#refName`) inside the component's Shadow DOM.
 * When `refName` is omitted, the decorated property name is used.
 *
 * @param refName Optional template reference name (without the leading `#`).
 * @example
 * ```ts
 * @ViewChild('searchInput') searchInput!: HTMLInputElement;
 * // Template: <input #searchInput type="text" />
 * // Later: this.searchInput.focus();
 * ```
 */
export function ViewChild(refName?: string) {
  return function (target: object, propertyKey: string) {
    const key = refName ?? propertyKey;
    Object.defineProperty(target, propertyKey, {
      get(this: ViewChildHost) {
        return this.__refs?.[key];
      },
      enumerable: true,
      configurable: true
    });
  };
}
