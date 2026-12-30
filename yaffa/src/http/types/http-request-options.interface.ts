import { CacheKey } from "./cache-key.type";
import { RetryConfig } from "./retry-config.interface";

/**
 * Per-request options for {@link HttpClient} methods (`get`, `post`, `put`, `patch`, `delete`).
 */
export interface HttpRequestOptions {
  /**
   * Additional request headers merged with `HttpClient` defaults.
   * @example `{ Authorization: 'Bearer token' }`
   */
  headers?: Record<string, string>;
  /**
   * Query string parameters appended to the URL (`undefined` values are omitted).
   * @example `{ _limit: 10, completed: true }`
   */
  params?: Record<string, string | number | boolean | undefined>;
  /**
   * Request timeout in milliseconds before aborting.
   * @example `5000`
   */
  timeoutMs?: number;
  /**
   * External `AbortSignal` to cancel the request.
   */
  signal?: AbortSignal;
  /**
   * Cache key (string or hierarchical tuple) for `GET` response caching and prefix invalidation.
   * @example `['tasks', 'list', filter]`
   */
  cacheKey?: CacheKey;
  /**
   * Cache time-to-live in milliseconds (defaults to `60_000`).
   * @example `30_000`
   */
  cacheTtlMs?: number;
  /**
   * When `true`, bypasses cached responses and forces a fresh network request.
   */
  forceRefresh?: boolean;
  /**
   * When `true`, returns expired cached data immediately while revalidating in the background.
   */
  staleWhileRevalidate?: boolean;
  /**
   * Retry count or detailed exponential-backoff {@link RetryConfig}.
   * @example `{ count: 2, delayMs: 250, backoffFactor: 2 }`
   */
  retry?: number | RetryConfig;
  /**
   * Optional callback invoked with upload progress (loaded / total bytes).
   */
  onUploadProgress?: (event: { loaded: number; total: number; percent: number }) => void;
  /**
   * Optional callback invoked with download progress as response chunks arrive.
   */
  onDownloadProgress?: (event: { loaded: number; total: number; percent: number }) => void;
  /**
   * Fetch credentials mode (`'include'`, `'same-origin'`, `'omit'`).
   * Overrides the default configured on `HttpModule.forRoot()` / `HttpClient.configure()`.
   */
  credentials?: RequestCredentials;
  /**
   * Response body parsing mode (defaults to automatic JSON/text based on `Content-Type`).
   * Use `'blob'` or `'arraybuffer'` for binary downloads.
   */
  responseType?: 'json' | 'text' | 'blob' | 'arraybuffer';
}
