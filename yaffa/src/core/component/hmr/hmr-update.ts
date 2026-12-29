import { applySharedStyles } from "../../styles/shared-styles";
import { hmrRegistry } from "./hmr-registry";

export function __hmrUpdate(selector: string, newMount: () => void, newUpdate: () => void) {
  if (typeof customElements !== 'undefined') {
    const ctor = customElements.get(selector) as { prototype?: { __mount?: () => void; __update?: () => void } } | undefined;
    if (ctor?.prototype) {
      ctor.prototype.__mount = newMount;
      ctor.prototype.__update = newUpdate;
    }
  }

  const instances = hmrRegistry.get(selector);
  if (!instances) return;
  instances.forEach(instance => {
    const comp = instance as typeof instance & {
      __teardownMount?: () => void;
      __componentSheet?: CSSStyleSheet | null;
    };
    comp.__teardownMount?.();

    if (comp.__componentSheet && 'adoptedStyleSheets' in instance.__root) {
      const prevSheet = comp.__componentSheet;
      instance.__root.adoptedStyleSheets = Array.from(instance.__root.adoptedStyleSheets || []).filter(
        s => s !== prevSheet
      );
      comp.__componentSheet = null;
    }

    instance.__mount = newMount;
    instance.__update = newUpdate;
    instance.__root.innerHTML = '';
    applySharedStyles(instance.__root);
    instance.__mount();
    instance.__runUpdateCycle();
  });
}
