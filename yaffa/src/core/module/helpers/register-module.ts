import { Route, Router } from "../../../router";
import { Injector, Provider } from "../../di";
import { ComponentConstructor, Constructor } from "../../types";
import { ModuleConstructor, ModuleImport } from "../types";

const registeredModules = new Set<Constructor>();
const registeredRouteMounts = new Set<string>();
const moduleMountIds = new WeakMap<Constructor, number>();
let nextMountId = 1;

function getMountKey(moduleClass: Constructor, effectiveBasePath: string): string {
  let id = moduleMountIds.get(moduleClass);
  if (!id) {
    id = nextMountId++;
    moduleMountIds.set(moduleClass, id);
  }
  return `${id}:${effectiveBasePath}`;
}

export function resetRegisteredModules(): void {
  registeredModules.clear();
  registeredRouteMounts.clear();
}

export interface RegisterModuleOptions {
  /** Overrides applied after module providers are registered, before eager class resolution. */
  overrideProviders?: Provider[];
  /** When `false`, skips registering routes (used by `loadModule()` which splices routes manually). */
  registerRoutes?: boolean;
}

/**
 * Registers a `@Module()` tree in two phases:
 * 1. Validates `@Module()`/`@Component()` and registers all providers across imports and root.
 * 2. Applies optional overrides, eagerly resolves class providers, and registers routes.
 */
export function registerModule(
  modOrWrapper: ModuleImport,
  inheritedBasePath = '',
  options: RegisterModuleOptions = {}
) {
  const eagerClasses: Constructor[] = [];
  const routeEntries: Array<{ moduleClass: Constructor; basePath: string; routes: Route[] }> = [];
  const newlyRegisteredModules: Constructor[] = [];
  const visiting = new Set<Constructor>();

  function collect(entry: ModuleImport, basePath: string) {
    const isWrapper = typeof entry === 'object' && 'ngModule' in entry;
    const moduleClass = isWrapper ? entry.ngModule : entry;
    if (visiting.has(moduleClass)) return;
    visiting.add(moduleClass);
    const effectiveBasePath = isWrapper
      ? Router.joinPaths(basePath, entry.basePath || '')
      : basePath;

    const meta = (moduleClass as ModuleConstructor).__moduleMeta;
    if (!meta) {
      visiting.delete(moduleClass);
      throw new Error(`[YAFFA] ${moduleClass.name} is not decorated with @Module()`);
    }

    try {
      if (!registeredModules.has(moduleClass)) {
        registeredModules.add(moduleClass);
        newlyRegisteredModules.push(moduleClass);

        meta.imports?.forEach(importedMod => collect(importedMod, effectiveBasePath));

        meta.providers?.forEach(provider => {
          Injector.registerProvider(provider);
          if (typeof provider === 'function') {
            eagerClasses.push(provider);
          }
        });

        meta.declarations?.forEach(comp => {
          const selector = (comp as ComponentConstructor).__selector;
          if (!selector) {
            throw new Error(
              `[YAFFA] ${comp.name} is declared in ${moduleClass.name} but missing @Component()`
            );
          }
        });
      } else if (meta.imports) {
        meta.imports.forEach(importedMod => collect(importedMod, effectiveBasePath));
      }

      if (options.registerRoutes !== false && meta.routes && meta.routes.length > 0) {
        const mountKey = getMountKey(moduleClass, effectiveBasePath);
        if (!registeredRouteMounts.has(mountKey)) {
          registeredRouteMounts.add(mountKey);
          routeEntries.push({
            moduleClass,
            basePath: effectiveBasePath,
            routes: meta.routes
          });
        }
      }
    } finally {
      visiting.delete(moduleClass);
    }
  }

  try {
    collect(modOrWrapper, inheritedBasePath);

    options.overrideProviders?.forEach(provider => {
      Injector.registerProvider(provider);
      if (typeof provider === 'function' && !eagerClasses.includes(provider)) {
        eagerClasses.push(provider);
      }
    });

    for (const cls of eagerClasses) {
      Injector.resolve(cls);
    }

    for (const { basePath, routes } of routeEntries) {
      const prefixed = prefixRoutes(routes, basePath);
      Router.addRoutes(prefixed);
    }
  } catch (err) {
    for (const cls of newlyRegisteredModules) {
      registeredModules.delete(cls);
    }
    for (const { moduleClass, basePath } of routeEntries) {
      registeredRouteMounts.delete(getMountKey(moduleClass, basePath));
    }
    throw err;
  }
}

export function prefixRoutes(routes: Route[], basePath: string): Route[] {
  if (!basePath || basePath === '/') return routes;
  return routes.map(route => {
    if (route.path === '*') return route;
    return {
      ...route,
      path: Router.joinPaths(basePath, route.path)
    };
  });
}
