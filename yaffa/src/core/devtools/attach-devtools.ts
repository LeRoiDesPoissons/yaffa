import { hmrRegistry } from "../component/hmr";
import { Injector } from "../di";
import { pipeRegistry } from "../pipes";
import { mountDevToolsOverlay } from "./devtools-overlay";
import { getRenderStats, resetRenderStats } from "./profiler";

export function attachDevtools(): void {
  if (typeof window === 'undefined') return;
  const globalWindow = window as unknown as Record<string, unknown>;
  globalWindow.__YAFFA__ = {
    components: () => {
      const result: Record<string, unknown[]> = {};
      for (const [tag, instances] of hmrRegistry.entries()) {
        result[tag] = Array.from(instances).map(inst => inst.__proxy);
      }
      return result;
    },
    injector: Injector,
    pipes: pipeRegistry,
    profiler: {
      stats: getRenderStats,
      reset: resetRenderStats
    },
    openOverlay: () => {
      const el = mountDevToolsOverlay();
      el?.toggle(true);
      return el;
    }
  };
}
