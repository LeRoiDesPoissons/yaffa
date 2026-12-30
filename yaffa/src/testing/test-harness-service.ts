import { clearDevToolsHistory, clearSharedStyles, Injector, Module, Provider, registerModule, resetRegisteredModules, resetRenderStats, setLocale } from "../core";
import { Router } from "../router";
import { ComponentFixture } from "./helpers";
import { TestingModuleConfig } from "./types";
import { ComponentConstructor, Constructor } from "../core/types";

/**
 * Component testing harness for configuring isolated modules, mocking DI providers, and mounting components in Vitest.
 */
export class TestHarnessService {
  private fixtures: ComponentFixture<unknown>[] = [];

  /** Resets previous test state and registers declarations, imports, and provider overrides for a test. */
  configureTestingModule(config: TestingModuleConfig) {
    this.reset();

    const overrideProviders: Provider[] = config.providers || [];

    @Module({
      declarations: config.declarations || [],
      imports: config.imports || [],
      providers: []
    })
    class DynamicTestModule {}

    registerModule(DynamicTestModule, '', { overrideProviders });
  }

  /** Mounts a `@Component()` class into the document body and returns its {@link ComponentFixture}. */
  createComponent<T>(componentClass: Constructor<T>, initialProps?: Partial<T>): ComponentFixture<T> {
    const selector = (componentClass as ComponentConstructor<T>).__selector;
    if (!selector) {
      throw new Error(
        `[yaffa/testing] ${componentClass.name} has no __selector. Ensure YaffaPlugin() is enabled in vite.config.ts.`
      );
    }
    const fixture = new ComponentFixture<T>(selector, initialProps);
    this.fixtures.push(fixture);
    return fixture;
  }

  /** Destroys mounted fixtures and clears `Injector`, registered modules, `Router`, and locale state. */
  reset() {
    const errors: unknown[] = [];
    const activeFixtures = this.fixtures.splice(0);
    for (const f of activeFixtures) {
      try {
        f.destroy();
      } catch (err) {
        errors.push(err);
      }
    }
    Injector.dispose();
    Injector.clear();
    resetRegisteredModules();
    Router.reset();
    clearSharedStyles();
    resetRenderStats();
    clearDevToolsHistory();
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // Ignore non-standard history environments
      }
    }
    setLocale('en-US');
    if (errors.length > 0) {
      throw errors[0];
    }
  }
}
