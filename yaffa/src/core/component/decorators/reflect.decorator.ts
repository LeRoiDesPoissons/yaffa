export interface HostBindingEntry {
  propKey: string;
  hostTarget: string;
}

interface ReflectTarget {
  __hostBindings?: HostBindingEntry[];
}

/**
 * Reflects a component property onto the host element's class, attribute, style, or property.
 *
 * @param hostProperty Target binding such as `'class.active'`, `'attr.disabled'`, or `'style.color'`.
 * @example
 * ```ts
 * @Reflect('class.selected') isSelected = false;
 * ```
 */
export function Reflect(hostProperty: string) {
  return function (target: object, propertyKey: string) {
    const bindingTarget = target as ReflectTarget;
    if (!Object.prototype.hasOwnProperty.call(target, '__hostBindings')) {
      bindingTarget.__hostBindings = bindingTarget.__hostBindings
        ? [...bindingTarget.__hostBindings]
        : [];
    }
    bindingTarget.__hostBindings!.push({ propKey: propertyKey, hostTarget: hostProperty });
  };
}
