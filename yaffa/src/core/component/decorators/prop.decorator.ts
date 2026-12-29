interface PropHost {
  [key: symbol]: unknown;
  __inputProps?: Set<string>;
  __recordInputChange?: (prop: string, prev: unknown, current: unknown) => void;
}

/**
 * Marks a component property as an external input binding (`[prop]="expr"`).
 * Changes trigger `onChanges()`, matching `@Observe()` watchers, and a batched DOM update.
 *
 * @example
 * ```ts
 * @Prop() task!: Task;
 * ```
 */
export function Prop() {
  return function (target: object, propertyKey: string) {
    const host = target as PropHost;
    if (!Object.prototype.hasOwnProperty.call(target, '__inputProps')) {
      host.__inputProps = new Set(host.__inputProps);
    }
    host.__inputProps!.add(propertyKey);

    const privateKey = Symbol(propertyKey);
    Object.defineProperty(target, propertyKey, {
      get(this: PropHost) { return this[privateKey]; },
      set(this: PropHost, val: unknown) {
        const prev = this[privateKey];
        if (!Object.is(prev, val)) {
          this[privateKey] = val;
          if (this.__recordInputChange) {
            this.__recordInputChange(propertyKey, prev, val);
          }
        }
      },
      enumerable: true,
      configurable: true
    });
  };
}
