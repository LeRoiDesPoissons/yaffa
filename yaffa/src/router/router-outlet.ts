import { Router } from "./router";

const SafeHTMLElement = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

/**
 * Built-in routing placeholder custom element (`<router-outlet>`).
 * Renders the matched route's component and automatically supports nested child outlets.
 */
export class RouterOutlet extends SafeHTMLElement {
  /** Nesting depth of this outlet within the component hierarchy (0 = root outlet). */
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
    let cursor: Node | null = this.parentNode;
    while (cursor) {
      if (cursor instanceof Element && cursor.tagName.toLowerCase() === 'router-outlet') {
        depth++;
      }
      if (typeof ShadowRoot !== 'undefined' && cursor instanceof ShadowRoot) {
        cursor = cursor.host;
      } else {
        cursor = cursor.parentNode;
      }
    }
    return depth;
  }
}
