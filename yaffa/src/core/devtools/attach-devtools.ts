import { hmrRegistry } from "../component/hmr";
import { Injector } from "../di";
import { pipeRegistry } from "../pipes";
import { configureDevTools, mountDevToolsOverlay } from "./devtools-overlay";
import {
  clearDevToolsHistory,
  DevToolsConfig,
  getDevToolsRequests,
  getHistoryState,
  isProductionEnvironment,
  jumpToHistory,
  stepHistoryBack,
  stepHistoryForward,
} from "./history";
import { getRenderStats, resetRenderStats } from "./profiler";

export function attachDevtools(): void {
  if (typeof window === 'undefined' || isProductionEnvironment()) return;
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
    history: {
      state: getHistoryState,
      back: stepHistoryBack,
      forward: stepHistoryForward,
      jump: jumpToHistory,
      clear: clearDevToolsHistory,
    },
    requests: getDevToolsRequests,
    configure: (config: DevToolsConfig) => configureDevTools(config),
    openOverlay: (config?: DevToolsConfig) => {
      const el = mountDevToolsOverlay(config);
      el?.toggle(true);
      return el;
    }
  };
}
