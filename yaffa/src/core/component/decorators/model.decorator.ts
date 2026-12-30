interface ModelHost extends HTMLElement {
  [key: symbol]: unknown;
  __inputProps?: Set<string>;
  __recordInputChange?: (prop: string, prev: unknown, current: unknown) => void;
}

/**
 * Marks a component property as a two-way bindable model (`[(prop)]="expr"`).
 * Acts like `@Prop()` for incoming updates and automatically dispatches a
 * `${propertyKey}Change` `CustomEvent` (with `detail: newValue`) whenever the value changes.
 *
 * @example
 * ```ts
 * @Model() value = '';
 * // Parent template: <search-box [(value)]="query"></search-box>
 * ```
 */
export function Model() {
  return function (target: object, propertyKey: string) {
    const host = target as ModelHost;
    if (!Object.prototype.hasOwnProperty.call(target, '__inputProps')) {
      host.__inputProps = new Set(host.__inputProps);
    }
    host.__inputProps!.add(propertyKey);

    const privateKey = Symbol(propertyKey);
    const eventName = `${propertyKey}Change`;
    Object.defineProperty(target, propertyKey, {
      get(this: ModelHost) {
        return this[privateKey];
      },
      set(this: ModelHost, val: unknown) {
        const prev = this[privateKey];
        if (!Object.is(prev, val)) {
          this[privateKey] = val;
          if (this.__recordInputChange) {
            this.__recordInputChange(propertyKey, prev, val);
          }
          if (this.isConnected && typeof CustomEvent !== 'undefined') {
            this.dispatchEvent(
              new CustomEvent(eventName, {
                detail: val,
                bubbles: false,
                composed: false
              })
            );
          }
        }
      },
      enumerable: true,
      configurable: true
    });
  };
}
