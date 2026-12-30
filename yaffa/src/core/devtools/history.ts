export type DevToolsModule =
  | 'components'
  | 'state'
  | 'requests'
  | 'routes'
  | 'di'
  | 'profiler';

export const ALL_DEVTOOLS_MODULES: readonly DevToolsModule[] = [
  'components',
  'state',
  'requests',
  'routes',
  'di',
  'profiler',
] as const;

export interface DevToolsConfig {
  /**
   * Whether to mount and show the DevTools overlay in development.
   * DevTools are **never** mounted in production regardless of this setting.
   * Defaults to `true` when calling `mountDevToolsOverlay()` directly.
   */
  enabled?: boolean;
  /**
   * Which DevTools modules/tabs to load.
   * Pass `'all'` (default) or an explicit subset such as `['components', 'state', 'requests']`.
   */
  modules?: 'all' | DevToolsModule[];
  /** Maximum number of history timeline entries to retain. Defaults to `200`. */
  maxHistory?: number;
  /** Optional override for production environment detection (useful in tests). */
  isProduction?: boolean;
}

export type DevToolsEventType = 'state' | 'component' | 'request' | 'ws' | 'route';

export interface DevToolsHistoryEntry {
  id: number;
  timestamp: number;
  type: DevToolsEventType;
  label: string;
  detail?: unknown;
  /** Optional callback invoked when time-traveling to this entry. */
  restore?: () => void;
}

export interface DevToolsRequestEntry {
  id: number;
  timestamp: number;
  kind: 'http' | 'ws';
  method: string;
  url: string;
  status?: number;
  durationMs?: number;
  ok?: boolean;
  payload?: unknown;
  response?: unknown;
  error?: string;
}

export interface DevToolsHistoryState {
  entries: DevToolsHistoryEntry[];
  cursor: number;
  canGoBack: boolean;
  canGoForward: boolean;
}

/**
 * Returns `true` when running in a production build.
 * DevTools are strictly disabled whenever this returns `true`.
 */
export function isProductionEnvironment(override?: boolean): boolean {
  if (override !== undefined) return override;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
    return true;
  }
  const metaEnv = (import.meta as unknown as { env?: { PROD?: boolean; MODE?: string } }).env;
  if (metaEnv?.PROD === true || metaEnv?.MODE === 'production') {
    return true;
  }
  return false;
}

export function resolveDevToolsModules(modules?: 'all' | DevToolsModule[]): DevToolsModule[] {
  if (!modules || modules === 'all') {
    return [...ALL_DEVTOOLS_MODULES];
  }
  const seen = new Set<DevToolsModule>();
  const resolved: DevToolsModule[] = [];
  for (const mod of modules) {
    if (ALL_DEVTOOLS_MODULES.includes(mod) && !seen.has(mod)) {
      seen.add(mod);
      resolved.push(mod);
    }
  }
  return resolved.length > 0 ? resolved : [...ALL_DEVTOOLS_MODULES];
}

let nextEventId = 1;
let maxHistorySize = 200;
let historyEntries: DevToolsHistoryEntry[] = [];
let historyCursor = -1;
let isTimeTraveling = false;
let requestEntries: DevToolsRequestEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors in DevTools
    }
  }
}

export function setDevToolsMaxHistory(max: number): void {
  if (!Number.isFinite(max)) return;
  maxHistorySize = Math.max(1, Math.floor(max));
  if (historyEntries.length > maxHistorySize) {
    const overflow = historyEntries.length - maxHistorySize;
    historyEntries = historyEntries.slice(overflow);
    historyCursor = Math.max(-1, historyCursor - overflow);
  }
}

export function subscribeDevToolsHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Records an application data-flow event into the DevTools timeline.
 * No-ops in production or while actively time-traveling.
 */
export function recordDevToolsEvent(
  event: Omit<DevToolsHistoryEntry, 'id' | 'timestamp'>
): DevToolsHistoryEntry | null {
  if (isTimeTraveling || isProductionEnvironment()) return null;

  // If the user stepped back and a new live event occurs, truncate the redo branch.
  if (historyCursor >= 0 && historyCursor < historyEntries.length - 1) {
    historyEntries = historyEntries.slice(0, historyCursor + 1);
  }

  const entry: DevToolsHistoryEntry = {
    id: nextEventId++,
    timestamp: Date.now(),
    ...event,
  };

  historyEntries.push(entry);
  if (historyEntries.length > maxHistorySize) {
    historyEntries.shift();
  }
  historyCursor = historyEntries.length - 1;
  notifyListeners();
  return entry;
}

/**
 * Records an HTTP or WebSocket request/message into both the Requests log and the History timeline.
 */
export function recordDevToolsRequest(
  req: Omit<DevToolsRequestEntry, 'id' | 'timestamp'>
): DevToolsRequestEntry | null {
  if (isProductionEnvironment()) return null;

  // Redact sensitive query parameters before storing in DevTools logs
  const sanitizedUrl = req.url.replace(
    /([?&](?:token|access_token|api_key|apikey|key|secret|password|auth)=)[^&#\s]*/gi,
    '$1[REDACTED]'
  );

  const entry: DevToolsRequestEntry = {
    id: nextEventId++,
    timestamp: Date.now(),
    ...req,
    url: sanitizedUrl,
  };

  requestEntries.push(entry);
  if (requestEntries.length > maxHistorySize) {
    requestEntries.shift();
  }

  recordDevToolsEvent({
    type: req.kind === 'ws' ? 'ws' : 'request',
    label: `${req.method} ${sanitizedUrl}${req.status !== undefined ? ` (${req.status})` : ''}`,
    detail: entry,
  });

  return entry;
}

export function getDevToolsRequests(): DevToolsRequestEntry[] {
  return [...requestEntries];
}

export function getHistoryState(): DevToolsHistoryState {
  return {
    entries: [...historyEntries],
    cursor: historyCursor,
    canGoBack: historyCursor > 0,
    canGoForward: historyCursor >= 0 && historyCursor < historyEntries.length - 1,
  };
}

export function jumpToHistory(index: number): DevToolsHistoryEntry | null {
  if (index < 0 || index >= historyEntries.length) return null;
  historyCursor = index;
  const entry = historyEntries[index];
  if (entry.restore) {
    isTimeTraveling = true;
    try {
      entry.restore();
    } finally {
      isTimeTraveling = false;
    }
  }
  notifyListeners();
  return entry;
}

export function stepHistoryBack(): DevToolsHistoryEntry | null {
  if (historyCursor <= 0) return null;
  return jumpToHistory(historyCursor - 1);
}

export function stepHistoryForward(): DevToolsHistoryEntry | null {
  if (historyCursor < 0 || historyCursor >= historyEntries.length - 1) return null;
  return jumpToHistory(historyCursor + 1);
}

export function clearDevToolsHistory(): void {
  historyEntries = [];
  historyCursor = -1;
  requestEntries = [];
  notifyListeners();
}
