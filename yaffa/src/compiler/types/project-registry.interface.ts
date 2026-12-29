import { ScannedRoute } from '../scan-project-routes';

export interface ProjectRegistry {
  selectorToComponent: Map<string, string>;
  declaredComponents: Set<string>;
  routes: ScannedRoute[];
}
