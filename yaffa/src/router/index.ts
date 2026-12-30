import { CurrentNavigation } from "./current-navigation";
import { RouterLink } from "./router-link";
import { RouterOutlet } from "./router-outlet";
import { Router } from './router';
import { RouterService } from './router-service';
export * from './types';
export { parseQueryParams } from './query-schema';
export type { QueryFieldSchema, QuerySchema, ParsedQuery } from './query-schema';

if (typeof customElements !== 'undefined') {
  if (!customElements.get('router-outlet')) customElements.define('router-outlet', RouterOutlet);
  if (!customElements.get('router-link')) customElements.define('router-link', RouterLink);
}

export {
  CurrentNavigation,
  Router,
  RouterService,
  RouterLink,
  RouterOutlet
}
