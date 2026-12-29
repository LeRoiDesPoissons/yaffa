import { Router } from "./router";

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Built-in routing placeholder custom element (`<router-outlet>`).
 * Renders the matched route's component and automatically supports nested child outlets.
 *
 * @example
 * ```html
 * <div class="layout">
 *   <nav><router-link to="/">Home</router-link></nav>
 *   <main>
 *     <router-outlet></router-outlet>
 *   </main>
 * </div>
 * ```
 */
export class RouterOutlet extends SafeHTMLElement {
  /** Nesting depth of this outlet within the component Shadow DOM hierarchy (0 = root outlet). */
  public depth = 0;
  /** Custom element tag name currently mounted inside this outlet. */
  public currentTag = '';

  public connectedCallback() {
    this.depth = this.computeDepth();
    Router.registerOutlet(this);
  }

  public disconnectedCallback() {
    Router.unregisterOutlet(this);
  }

  private computeDepth(): number {
    let depth = 0;
    let node: Node | null = this;
    while (node) {
      const root = node.getRootNode();
      if (root instanceof ShadowRoot) {
        if (root.host.parentElement?.tagName.toLowerCase() === 'router-outlet') {
          depth++;
        }
        node = root.host;
      } else {
        break;
      }
    }
    return depth;
  }
}
