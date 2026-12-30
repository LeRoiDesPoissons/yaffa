import { Injectable } from "../core";
import { HttpError } from "./helpers";
import {
  ApiSchemaValidationError,
  ApiSchemaValidationMode,
  matchOpenApiPath,
  OpenApiDocument,
  validateAgainstJsonSchema
} from "./schema/openapi-schema";
import { recordDevToolsRequest } from "../core/devtools/history";
import { ScopedHttpClient } from "./http-module";
import { RequestInterceptor, ResponseInterceptor, HttpRequestOptions, HttpRequestConfig, RetryConfig, CacheKey } from "./types";

interface CacheEntry {
  segments: string[];
  data: unknown;
  expiresAt: number;
}

interface InFlightEntry {
  segments: string[];
  promise: Promise<unknown>;
  invalidated: boolean;
}

const DEFAULT_RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const DEFAULT_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 500;

function mergeHeadersCaseInsensitive(
  base: Record<string, string>,
  override?: Record<string, string>
): Record<string, string> {
  const result: Record<string, string> = {};
  const keyMap = new Map<string, string>();
  const apply = (src?: Record<string, string>) => {
    if (!src) return;
    for (const [k, v] of Object.entries(src)) {
      const lower = k.toLowerCase();
      const prevKey = keyMap.get(lower);
      if (prevKey && prevKey !== k) {
        delete result[prevKey];
      }
      keyMap.set(lower, k);
      result[k] = v;
    }
  };
  apply(base);
  apply(override);
  return result;
}

function canonicalHeaderKey(headers: Record<string, string>): string {
  const entries = Object.entries(headers)
    .map(([k, v]) => [k.toLowerCase(), v] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

/**
 * Injectable HTTP client with typed methods, request/response interceptors,
 * exponential-backoff retries, GET deduplication, SWR caching, and hierarchical `CacheKey` caching.
 */
@Injectable()
export class HttpClient {
  private baseUrl = '';
  private defaultCredentials?: RequestCredentials;
  private defaultHeaders: Record<string, string> = {
    Accept: 'application/json'
  };
  private requestInterceptors: RequestInterceptor[] = [];
  private responseInterceptors: ResponseInterceptor[] = [];

  private cache = new Map<string, CacheEntry>();
  private inFlight = new Map<string, InFlightEntry>();
  private trackedFlights = new Set<InFlightEntry>();
  private apiSchema: OpenApiDocument | null = null;
  private schemaValidationMode: ApiSchemaValidationMode = 'strict';
  private schemaReadyPromise: Promise<OpenApiDocument | null> | null = null;

  /**
   * Registers an OpenAPI 3.x JSON schema for runtime request/response validation.
   * Defaults to `'strict'` mode (throws {@link ApiSchemaValidationError} on mismatch).
   */
  public useSchema(doc: OpenApiDocument | null, options: { mode?: ApiSchemaValidationMode } = {}): void {
    this.apiSchema = doc;
    this.schemaValidationMode = options.mode ?? 'strict';
    this.schemaReadyPromise = null;
  }

  /**
   * Fetches an OpenAPI 3.x JSON schema from a remote or relative URL (e.g. `'/api/openapi.json'`)
   * and enables runtime validation once loaded. Subsequent requests automatically await the schema load.
   */
  public useSchemaFromUrl(
    schemaUrl: string,
    options: { mode?: ApiSchemaValidationMode } = {}
  ): Promise<OpenApiDocument | null> {
    this.schemaValidationMode = options.mode ?? 'strict';
    const resolvedUrl = /^https?:\/\//i.test(schemaUrl)
      ? schemaUrl
      : this.baseUrl && schemaUrl !== this.baseUrl && !schemaUrl.startsWith(this.baseUrl + '/')
        ? `${this.baseUrl}${schemaUrl.startsWith('/') ? schemaUrl : `/${schemaUrl}`}`
        : schemaUrl;

    const loadPromise = (async (): Promise<OpenApiDocument | null> => {
      try {
        const res = await fetch(resolvedUrl, { headers: { Accept: 'application/json' } });
        if (!res.ok) {
          console.warn(`[yaffa/http] Failed to fetch OpenAPI schema from ${resolvedUrl}: HTTP ${res.status}`);
          return null;
        }
        const doc = (await res.json()) as OpenApiDocument;
        this.apiSchema = doc;
        return doc;
      } catch (err) {
        console.warn(`[yaffa/http] Failed to fetch OpenAPI schema from ${resolvedUrl}:`, err);
        return null;
      }
    })();

    this.schemaReadyPromise = loadPromise;
    return loadPromise;
  }

  /** Configures a default `baseUrl`, `credentials`, and/or default request `headers` for all requests. */
  public configure(options: { baseUrl?: string; headers?: Record<string, string>; credentials?: RequestCredentials }) {
    if (options.baseUrl !== undefined) {
      this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    }
    if (options.headers) {
      this.defaultHeaders = mergeHeadersCaseInsensitive(this.defaultHeaders, options.headers);
    }
    if (options.credentials !== undefined) {
      this.defaultCredentials = options.credentials;
    }
  }

  /**
   * Opens a Server-Sent Events (SSE) stream using native `EventSource` against `url` (prefixed with `baseUrl`).
   * Returns a handle with `close()` to terminate the stream.
   */
  public stream<T = string>(
    url: string,
    options: {
      onMessage: (data: T, event: MessageEvent) => void;
      onOpen?: (event: Event) => void;
      onError?: (event: Event) => void;
      eventName?: string;
      parseJson?: boolean;
      withCredentials?: boolean;
      params?: Record<string, string | number | boolean | undefined>;
    }
  ): { close: () => void } {
    if (typeof EventSource === 'undefined') {
      throw new Error('[yaffa/http] EventSource is not available in this environment.');
    }
    const fullUrl = this.buildUrl(url, options.params);
    const withCredentials = options.withCredentials ?? this.defaultCredentials === 'include';
    const es = new EventSource(fullUrl, { withCredentials });

    const handleMsg = (ev: MessageEvent) => {
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
      if (options.parseJson) {
        try {
          options.onMessage(JSON.parse(raw) as T, ev);
        } catch {
          options.onMessage(raw as unknown as T, ev);
        }
      } else {
        options.onMessage(raw as unknown as T, ev);
      }
    };

    if (options.eventName) {
      es.addEventListener(options.eventName, handleMsg as EventListener);
    } else {
      es.onmessage = handleMsg;
    }
    if (options.onOpen) es.onopen = options.onOpen;
    if (options.onError) es.onerror = options.onError;

    return { close: () => es.close() };
  }

  /**
   * Returns a path-scoped client sharing this client's `baseUrl`, headers, interceptors, cache, and OpenAPI schema.
   * All relative URLs are prefixed with `pathPrefix` and TypeScript route autocomplete narrows to routes under `pathPrefix`.
   */
  public scope<Prefix extends string>(pathPrefix: Prefix): ScopedHttpClient<Prefix> {
    return new ScopedHttpClient(this, pathPrefix);
  }

  /** Registers an async or sync interceptor invoked before each HTTP attempt; returns an unsubscribe function. */
  public addRequestInterceptor(interceptor: RequestInterceptor): () => void {
    this.requestInterceptors.push(interceptor);
    return () => {
      const idx = this.requestInterceptors.indexOf(interceptor);
      if (idx !== -1) this.requestInterceptors.splice(idx, 1);
    };
  }

  /** Registers an async or sync interceptor invoked on each raw `Response`; returns an unsubscribe function. */
  public addResponseInterceptor(interceptor: ResponseInterceptor): () => void {
    this.responseInterceptors.push(interceptor);
    return () => {
      const idx = this.responseInterceptors.indexOf(interceptor);
      if (idx !== -1) this.responseInterceptors.splice(idx, 1);
    };
  }

  /** Invalidates cached and in-flight entries matching a key, hierarchical array prefix, or `RegExp`. */
  public invalidateCache(matcher: CacheKey | RegExp): void {
    if (matcher instanceof RegExp) {
      const matches = (entry: { segments: string[] }, serializedKey: string) => {
        if (matcher.global || matcher.sticky) matcher.lastIndex = 0;
        if (matcher.test(serializedKey)) return true;
        if (matcher.global || matcher.sticky) matcher.lastIndex = 0;
        return matcher.test(entry.segments.join('/'));
      };
      for (const [key, entry] of this.cache.entries()) {
        if (matches(entry, key)) this.cache.delete(key);
      }
      for (const [key, entry] of this.inFlight.entries()) {
        if (matches(entry, key)) {
          entry.invalidated = true;
          this.inFlight.delete(key);
        }
      }
      for (const entry of this.trackedFlights) {
        if (matches(entry, JSON.stringify(entry.segments))) {
          entry.invalidated = true;
        }
      }
      return;
    }

    const targetSegments = this.normalizeKeySegments(matcher);
    const isArrayPrefix = Array.isArray(matcher);

    for (const [serializedKey, entry] of this.cache.entries()) {
      if (this.matchesSegments(entry.segments, targetSegments, isArrayPrefix)) {
        this.cache.delete(serializedKey);
      }
    }

    for (const [serializedKey, entry] of this.inFlight.entries()) {
      if (this.matchesSegments(entry.segments, targetSegments, isArrayPrefix)) {
        entry.invalidated = true;
        this.inFlight.delete(serializedKey);
      }
    }

    for (const entry of this.trackedFlights) {
      if (this.matchesSegments(entry.segments, targetSegments, isArrayPrefix)) {
        entry.invalidated = true;
      }
    }
  }

  /** Clears all cached responses and marks all in-flight cached requests as invalidated. */
  public clearCache(): void {
    this.cache.clear();
    for (const entry of this.inFlight.values()) {
      entry.invalidated = true;
    }
    for (const entry of this.trackedFlights) {
      entry.invalidated = true;
    }
    this.inFlight.clear();
  }

  public get<T>(url: string, options?: HttpRequestOptions): Promise<T> {
    return this.request<T>({ method: 'GET', url, ...options });
  }

  public post<T, B = unknown>(url: string, body?: B, options?: HttpRequestOptions): Promise<T> {
    return this.request<T>({ method: 'POST', url, body, ...options });
  }

  public put<T, B = unknown>(url: string, body?: B, options?: HttpRequestOptions): Promise<T> {
    return this.request<T>({ method: 'PUT', url, body, ...options });
  }

  public patch<T, B = unknown>(url: string, body?: B, options?: HttpRequestOptions): Promise<T> {
    return this.request<T>({ method: 'PATCH', url, body, ...options });
  }

  public delete<T = void>(url: string, options?: HttpRequestOptions): Promise<T> {
    return this.request<T>({ method: 'DELETE', url, ...options });
  }

  public async request<T>(initialConfig: HttpRequestConfig): Promise<T> {
    const isGet = initialConfig.method === 'GET';
    const rawCacheKey = isGet ? initialConfig.cacheKey : undefined;
    const segments = rawCacheKey !== undefined ? this.normalizeKeySegments(rawCacheKey) : undefined;
    const serializedKey = segments ? JSON.stringify(segments) : undefined;
    const mergedHeaders = mergeHeadersCaseInsensitive(this.defaultHeaders, initialConfig.headers);
    const dedupeKey =
      isGet && !initialConfig.signal && !initialConfig.forceRefresh
        ? serializedKey ??
          `GET:${this.buildUrl(initialConfig.url, initialConfig.params)}:${initialConfig.responseType ?? 'json'}:${initialConfig.credentials ?? this.defaultCredentials ?? ''}:${canonicalHeaderKey(mergedHeaders)}`
        : undefined;

    if (serializedKey && segments && !initialConfig.forceRefresh) {
      const cached = this.cache.get(serializedKey);
      if (cached && cached.expiresAt > Date.now()) {
        // LRU promote
        this.cache.delete(serializedKey);
        this.cache.set(serializedKey, cached);
        return cached.data as T;
      }
      if (cached && initialConfig.staleWhileRevalidate) {
        if (!this.inFlight.has(serializedKey)) {
          const swrEntry: InFlightEntry = {
            segments,
            promise: Promise.resolve(),
            invalidated: false
          };
          this.trackedFlights.add(swrEntry);
          const bgPromise = this.executeWithRetry<T>({
            ...initialConfig,
            signal: undefined,
            forceRefresh: true
          }).then(data => {
            if (!swrEntry.invalidated) {
              const ttl = initialConfig.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
              if (ttl > 0) {
                this.setCacheEntry(serializedKey, {
                  segments,
                  data,
                  expiresAt: Date.now() + ttl
                });
              }
            }
            return data;
          });
          swrEntry.promise = bgPromise;
          this.inFlight.set(serializedKey, swrEntry);
          const cleanupSwr = () => {
            this.trackedFlights.delete(swrEntry);
            if (this.inFlight.get(serializedKey) === swrEntry) {
              this.inFlight.delete(serializedKey);
            }
          };
          bgPromise.then(cleanupSwr, cleanupSwr);
        }
        return cached.data as T;
      }
      if (cached) {
        this.cache.delete(serializedKey);
      }
    }

    if (dedupeKey) {
      const existingFlight = this.inFlight.get(dedupeKey);
      if (existingFlight) {
        return existingFlight.promise as Promise<T>;
      }
    }

    const flightEntry: InFlightEntry | null =
      dedupeKey || serializedKey
        ? { segments: segments ?? [dedupeKey!], promise: Promise.resolve(), invalidated: false }
        : null;

    if (flightEntry) {
      this.trackedFlights.add(flightEntry);
    }

    const executePromise = this.executeWithRetry<T>(initialConfig).then(data => {
      if (serializedKey && segments && (!flightEntry || !flightEntry.invalidated)) {
        const ttl = initialConfig.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
        if (ttl > 0) {
          this.setCacheEntry(serializedKey, {
            segments,
            data,
            expiresAt: Date.now() + ttl
          });
        }
      }
      return data;
    });

    if (dedupeKey && flightEntry) {
      flightEntry.promise = executePromise;
      this.inFlight.set(dedupeKey, flightEntry);
    }

    if (flightEntry) {
      const cleanup = () => {
        this.trackedFlights.delete(flightEntry);
        if (dedupeKey && this.inFlight.get(dedupeKey) === flightEntry) {
          this.inFlight.delete(dedupeKey);
        }
      };
      executePromise.then(cleanup, cleanup);
    }

    return executePromise;
  }

  private setCacheEntry(key: string, entry: CacheEntry) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const now = Date.now();
      for (const [k, v] of this.cache.entries()) {
        if (v.expiresAt <= now) this.cache.delete(k);
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, entry);
  }

  private normalizeKeySegments(key: CacheKey): string[] {
    if (Array.isArray(key)) {
      return key.map(part => String(part ?? ''));
    }
    return [String(key)];
  }

  private matchesSegments(
    entrySegments: string[],
    targetSegments: string[],
    allowPrefix: boolean
  ): boolean {
    if (allowPrefix) {
      if (targetSegments.length > entrySegments.length) return false;
      return targetSegments.every((seg, idx) => entrySegments[idx] === seg);
    }
    return (
      entrySegments.length === targetSegments.length &&
      targetSegments.every((seg, idx) => entrySegments[idx] === seg)
    );
  }

  private buildUrl(url: string, params?: HttpRequestOptions['params']): string {
    const isAbsolute = /^(?:[a-z][a-z\d+\-.]*:)?\/\//i.test(url);
    const full = isAbsolute
      ? url
      : this.baseUrl
      ? `${this.baseUrl}/${url.replace(/^\/+/, '')}`
      : url;

    if (!params) return full;

    const hashIdx = full.indexOf('#');
    const baseWithoutHash = hashIdx === -1 ? full : full.slice(0, hashIdx);
    const hash = hashIdx === -1 ? '' : full.slice(hashIdx);

    const searchParams = new URLSearchParams();
    for (const [key, val] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
      if (val !== undefined) {
        searchParams.set(key, String(val));
      }
    }

    const qs = searchParams.toString();
    if (!qs) return full;
    return `${baseWithoutHash}${baseWithoutHash.includes('?') ? '&' : '?'}${qs}${hash}`;
  }

  private normalizeRetryConfig(retry?: number | RetryConfig): RetryConfig {
    if (!retry) return { count: 0 };
    if (typeof retry === 'number') {
      return { count: retry, delayMs: 300, backoffFactor: 2 };
    }
    return {
      count: retry.count,
      delayMs: retry.delayMs ?? 300,
      backoffFactor: retry.backoffFactor ?? 2,
      retryOnStatus: retry.retryOnStatus
    };
  }

  private shouldRetry(err: unknown, policy: RetryConfig, externalSignal?: AbortSignal): boolean {
    if (externalSignal?.aborted) {
      return false;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      return false;
    }

    if (err instanceof HttpError) {
      const allowedStatuses = policy.retryOnStatus
        ? new Set(policy.retryOnStatus)
        : DEFAULT_RETRY_STATUSES;
      return allowedStatuses.has(err.status);
    }

    return err instanceof TypeError;
  }

  private sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private isNativeBodyInit(body: unknown): body is BodyInit {
    if (typeof body === 'string') return true;
    if (typeof FormData !== 'undefined' && body instanceof FormData) return true;
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return true;
    if (typeof Blob !== 'undefined' && body instanceof Blob) return true;
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return true;
    if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) return true;
    return false;
  }

  private async executeSingleAttempt<T>(initialConfig: HttpRequestConfig): Promise<T> {
    const initialUrl =
      this.baseUrl && (/^(?:https?:)?\/\//i.test(this.baseUrl))
        ? this.buildUrl(initialConfig.url)
        : initialConfig.url;

    let config: HttpRequestConfig = {
      ...initialConfig,
      url: initialUrl,
      headers: mergeHeadersCaseInsensitive(this.defaultHeaders, initialConfig.headers)
    };

    for (const interceptor of this.requestInterceptors) {
      config = await interceptor(config);
    }

    const scopedMiddlewares = (initialConfig as HttpRequestConfig & { _middlewares?: RequestInterceptor[] })._middlewares;
    if (scopedMiddlewares && scopedMiddlewares.length > 0) {
      for (const mw of scopedMiddlewares) {
        config = await mw(config);
      }
    }

    const fullUrl = this.buildUrl(config.url, config.params);

    if (this.schemaReadyPromise && !this.apiSchema) {
      await this.schemaReadyPromise;
    }

    let matchedPath =
      this.apiSchema && this.schemaValidationMode !== 'off'
        ? matchOpenApiPath(fullUrl, this.apiSchema.paths)
        : null;
    if (!matchedPath && this.apiSchema && this.schemaValidationMode !== 'off' && this.baseUrl) {
      matchedPath = matchOpenApiPath(config.url, this.apiSchema.paths);
      if (!matchedPath) {
        let basePrefix = this.baseUrl;
        if (/^https?:\/\//i.test(basePrefix)) {
          try {
            basePrefix = new URL(basePrefix).pathname;
          } catch {
            // keep raw basePrefix
          }
        }
        basePrefix = basePrefix.replace(/\/+$/, '');
        if (basePrefix && fullUrl.startsWith(basePrefix)) {
          const stripped = fullUrl.slice(basePrefix.length) || '/';
          matchedPath = matchOpenApiPath(stripped, this.apiSchema.paths);
        }
      }
    }
    const matchedOp = matchedPath?.item?.[
      config.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete'
    ];

    if (matchedOp && this.apiSchema && config.body !== undefined) {
      const reqSchema = matchedOp.requestBody?.content?.['application/json']?.schema;
      if (reqSchema) {
        const issues = validateAgainstJsonSchema(config.body, reqSchema, this.apiSchema);
        if (issues.length > 0) {
          const err = new ApiSchemaValidationError('request', `${config.method} ${fullUrl}`, issues);
          if (this.schemaValidationMode === 'strict') throw err;
          console.warn(err.message);
        }
      }
    }

    const headers: Record<string, string> = { ...config.headers };

    let serializedBody: BodyInit | undefined;
    if (config.body !== undefined && config.body !== null) {
      if (this.isNativeBodyInit(config.body)) {
        serializedBody = config.body;
      } else {
        const hasContentType = Object.keys(headers).some(k => k.toLowerCase() === 'content-type');
        if (!hasContentType) {
          headers['Content-Type'] = 'application/json';
        }
        serializedBody = JSON.stringify(config.body);
      }
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId =
      config.timeoutMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, config.timeoutMs)
        : undefined;

    const onExternalAbort = () => controller.abort();
    if (config.signal) {
      if (config.signal.aborted) {
        controller.abort();
      } else {
        config.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const startedAt = Date.now();
    if (config.onUploadProgress && serializedBody !== undefined) {
      const total =
        typeof serializedBody === 'string'
          ? serializedBody.length
          : serializedBody instanceof Blob
            ? serializedBody.size
            : serializedBody instanceof ArrayBuffer
              ? serializedBody.byteLength
              : 0;
      config.onUploadProgress({ loaded: 0, total, percent: 0 });
    }
    try {
      const credentials = config.credentials ?? this.defaultCredentials;
      let response = await fetch(fullUrl, {
        method: config.method,
        headers,
        body: serializedBody,
        signal: controller.signal,
        ...(credentials !== undefined ? { credentials } : {}),
      });

      if (config.onUploadProgress && serializedBody !== undefined) {
        const total =
          typeof serializedBody === 'string'
            ? serializedBody.length
            : serializedBody instanceof Blob
              ? serializedBody.size
              : serializedBody instanceof ArrayBuffer
                ? serializedBody.byteLength
                : 0;
        config.onUploadProgress({ loaded: total, total, percent: 100 });
      }

      const retryFetch = (overrideHeaders?: Record<string, string>) =>
        fetch(fullUrl, {
          method: config.method,
          headers: overrideHeaders ? mergeHeadersCaseInsensitive(headers, overrideHeaders) : headers,
          body: serializedBody,
          signal: controller.signal,
          ...(credentials !== undefined ? { credentials } : {}),
        });

      for (const interceptor of this.responseInterceptors) {
        response = await interceptor(response, config, retryFetch);
      }

      if (response.status === 204 || response.status === 205 || response.status === 304) {
        recordDevToolsRequest({
          kind: 'http',
          method: config.method,
          url: fullUrl,
          status: response.status,
          durationMs: Date.now() - startedAt,
          ok: true,
          payload: config.body,
        });
        return undefined as T;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isJson = contentType.includes('application/json') || contentType.includes('+json');
      let data: unknown;
      if (config.responseType === 'blob') {
        data = await response.blob();
      } else if (config.responseType === 'arraybuffer') {
        data = await response.arrayBuffer();
      } else {
        let rawText: string;
        if (config.onDownloadProgress && response.body && typeof response.body.getReader === 'function') {
          const total = Number(response.headers.get('content-length') || 0);
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let loaded = 0;
          let text = '';
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              loaded += value.byteLength;
              text += decoder.decode(value, { stream: true });
              const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
              config.onDownloadProgress({ loaded, total, percent });
            }
          } finally {
            reader.releaseLock();
          }
          text += decoder.decode();
          if (total === 0) {
            config.onDownloadProgress({ loaded, total: loaded, percent: 100 });
          }
          rawText = text;
        } else {
          rawText = await response.text();
        }
        if (config.responseType === 'text') {
          data = rawText;
        } else if (isJson) {
          if (!rawText.trim()) {
            data = undefined;
          } else if (!response.ok) {
            try {
              data = JSON.parse(rawText);
            } catch {
              data = rawText;
            }
          } else {
            data = JSON.parse(rawText);
          }
        } else {
          data = rawText;
        }
      }

      if (!response.ok) {
        recordDevToolsRequest({
          kind: 'http',
          method: config.method,
          url: fullUrl,
          status: response.status,
          durationMs: Date.now() - startedAt,
          ok: false,
          payload: config.body,
          error: `${response.status} ${response.statusText}`,
        });
        throw new HttpError(response.status, response.statusText, data, fullUrl);
      }

      recordDevToolsRequest({
        kind: 'http',
        method: config.method,
        url: fullUrl,
        status: response.status,
        durationMs: Date.now() - startedAt,
        ok: true,
        payload: config.body,
        response: data,
      });

      if (matchedOp && this.apiSchema) {
        const respDef = matchedOp.responses?.[String(response.status)] ?? matchedOp.responses?.['200'];
        const respSchema = respDef?.content?.['application/json']?.schema;
        if (respSchema) {
          const issues = validateAgainstJsonSchema(data, respSchema, this.apiSchema);
          if (issues.length > 0) {
            const err = new ApiSchemaValidationError('response', `${config.method} ${fullUrl}`, issues);
            if (this.schemaValidationMode === 'strict') throw err;
            console.warn(err.message);
          }
        }
      }

      return data as T;
    } catch (err) {
      if (timedOut && !config.signal?.aborted) {
        throw new HttpError(408, 'Request Timeout', undefined, fullUrl);
      }
      throw err;
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      config.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private async executeWithRetry<T>(initialConfig: HttpRequestConfig): Promise<T> {
    const retryPolicy = this.normalizeRetryConfig(initialConfig.retry);
    let attempt = 0;

    while (true) {
      try {
        return await this.executeSingleAttempt<T>(initialConfig);
      } catch (err: unknown) {
        const canRetry =
          attempt < retryPolicy.count &&
          this.shouldRetry(err, retryPolicy, initialConfig.signal);
        if (!canRetry) {
          throw err;
        }

        const backoff =
          (retryPolicy.delayMs ?? 300) * Math.pow(retryPolicy.backoffFactor ?? 2, attempt);
        attempt++;
        await this.sleep(backoff, initialConfig.signal);
      }
    }
  }
}
