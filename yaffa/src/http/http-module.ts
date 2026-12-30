import { Injector, InjectionToken } from '../core/di';
import { Module } from '../core/module/decorators';
import type { ModuleWithProviders } from '../core/module/types';
import type { HttpClient } from './http-client';
import { HttpClient as HttpClientImpl } from './http-client';
import type { HttpMiddleware } from './middleware';
import type { ApiSchemaValidationMode, OpenApiDocument } from './schema/openapi-schema';
import type { CacheKey, HttpRequestConfig, HttpRequestOptions, ResponseInterceptor } from './types';

/**
 * Module-augmentation interface populated by `yaffa api:sync <openapi.json>`.
 * Keys are API route paths (e.g. `'/users'`, `'/users/{id}'`).
 */
export interface YaffaApiRoutes {}

/**
 * Resolves to the relative sub-paths under `Prefix` when `YaffaApiRoutes` is populated,
 * or `string` when no schema types have been generated yet.
 */
export type ScopedApiPath<Prefix extends string> =
  keyof YaffaApiRoutes extends never
    ? string
    : {
        [K in keyof YaffaApiRoutes & string]: K extends Prefix
          ? '' | '/'
          : K extends `${Prefix}/${infer Rest}`
            ? `/${Rest}`
            : never;
      }[keyof YaffaApiRoutes & string];

export type OpenApiSchemaSource =
  | {
      /** OpenAPI 3.x document used for runtime request/response validation. Cannot be combined with `schemaUrl`. */
      schema?: OpenApiDocument;
      schemaUrl?: never;
    }
  | {
      schema?: never;
      /** URL from which to fetch the OpenAPI 3.x JSON spec at runtime (e.g. `'/api/openapi.json'`). Cannot be combined with `schema`. */
      schemaUrl?: string;
    };

export type HttpModuleConfig = {
  /** Base URL prepended to all relative requests (e.g. `'/api'` or `'https://api.example.com'`). */
  baseUrl?: string;
  /** Default headers merged into every request. */
  headers?: Record<string, string>;
  /** Default fetch credentials mode (`'include'`, `'same-origin'`, `'omit'`). */
  credentials?: RequestCredentials;
  /** Validation mode when `schema` or `schemaUrl` is provided (defaults to `'strict'`). */
  schemaMode?: ApiSchemaValidationMode;
  /** Global request middlewares (e.g. `[bearerAuth(...), xsrfMiddleware()]`). */
  middlewares?: HttpMiddleware<any, any>[];
  /** Global response middlewares (e.g. `[refreshAuthInterceptor(...)]`). */
  responseMiddlewares?: ResponseInterceptor[];
} & OpenApiSchemaSource;

export interface HttpFeatureConfig<Prefix extends string = string> {
  /** Path prefix for all HTTP requests in this feature (e.g. `'/users'`). */
  path: Prefix;
  /** Extra middlewares applied only to requests made through this feature's scoped client. */
  middlewares?: HttpMiddleware<any, any>[];
  /** Optional custom `InjectionToken` under which to register the feature's `ScopedHttpClient`. */
  token?: InjectionToken<ScopedHttpClient<Prefix>>;
}

export const HTTP_MODULE_CONFIG = new InjectionToken<HttpModuleConfig>('HTTP_MODULE_CONFIG');

function joinPathPrefix(prefix: string, path: string): string {
  const cleanPrefix = prefix.replace(/\/+$/, '');
  if (!path || path === '/') return cleanPrefix || '/';
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanPrefix}${cleanPath}`;
}

/**
 * A path-scoped view over a root {@link HttpClient}.
 * Shares the root client's `baseUrl`, headers, global middlewares, cache, and OpenAPI schema,
 * while prefixing all relative paths with `Prefix`, running service/feature-level middlewares,
 * and narrowing TypeScript route autocomplete to only routes under `Prefix`.
 */
export class ScopedHttpClient<Prefix extends string = string> {
  private readonly middlewares: HttpMiddleware<any, any>[];

  constructor(
    private readonly parent: HttpClient,
    public readonly pathPrefix: Prefix,
    middlewares: HttpMiddleware<any, any>[] = []
  ) {
    this.middlewares = [...middlewares];
  }

  /**
   * Returns a new scoped client with additional service-level middlewares appended.
   * Example: `this.api = http.scope('/users').use(bearerAuth(() => token));`
   */
  public use(...middlewares: HttpMiddleware<any, any>[]): ScopedHttpClient<Prefix> {
    return new ScopedHttpClient(this.parent, this.pathPrefix, [...this.middlewares, ...middlewares]);
  }

  private async applyMiddlewares(
    method: HttpRequestConfig['method'],
    url: string,
    body?: unknown,
    options?: HttpRequestOptions
  ): Promise<{ url: string; body?: unknown; options?: HttpRequestOptions }> {
    const fullPath = joinPathPrefix(this.pathPrefix, url);
    if (this.middlewares.length === 0) {
      return { url: fullPath, body, options };
    }
    let cfg: HttpRequestConfig = {
      method,
      url: fullPath,
      body,
      headers: { ...(options?.headers ?? {}) },
      params: options?.params,
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      credentials: options?.credentials,
      retry: options?.retry,
      cacheKey: options?.cacheKey,
      cacheTtlMs: options?.cacheTtlMs,
      forceRefresh: options?.forceRefresh,
      staleWhileRevalidate: options?.staleWhileRevalidate,
      onUploadProgress: options?.onUploadProgress,
      onDownloadProgress: options?.onDownloadProgress,
      responseType: options?.responseType,
    };
    for (const mw of this.middlewares) {
      cfg = await mw(cfg);
    }
    return {
      url: cfg.url,
      body: cfg.body,
      options: {
        ...options,
        headers: cfg.headers,
        params: cfg.params,
        timeoutMs: cfg.timeoutMs,
        signal: cfg.signal,
        credentials: cfg.credentials,
        retry: cfg.retry,
        cacheKey: cfg.cacheKey,
        cacheTtlMs: cfg.cacheTtlMs,
        forceRefresh: cfg.forceRefresh,
        staleWhileRevalidate: cfg.staleWhileRevalidate,
        onUploadProgress: cfg.onUploadProgress,
        onDownloadProgress: cfg.onDownloadProgress,
        responseType: cfg.responseType,
      },
    };
  }

  public async get<T = unknown>(url: ScopedApiPath<Prefix>, options?: HttpRequestOptions): Promise<T> {
    const req = await this.applyMiddlewares('GET', url, undefined, options);
    return this.parent.get<T>(req.url, req.options);
  }

  public async post<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    const req = await this.applyMiddlewares('POST', url, body, options);
    return this.parent.post<T>(req.url, req.body, req.options);
  }

  public async put<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    const req = await this.applyMiddlewares('PUT', url, body, options);
    return this.parent.put<T>(req.url, req.body, req.options);
  }

  public async patch<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    const req = await this.applyMiddlewares('PATCH', url, body, options);
    return this.parent.patch<T>(req.url, req.body, req.options);
  }

  public async delete<T = unknown>(url: ScopedApiPath<Prefix>, options?: HttpRequestOptions): Promise<T> {
    const req = await this.applyMiddlewares('DELETE', url, undefined, options);
    return this.parent.delete<T>(req.url, req.options);
  }

  public invalidateCache(matcher: CacheKey | RegExp): void {
    this.parent.invalidateCache(matcher);
  }

  /** Creates a deeper path-scoped client under this prefix, inheriting this client's middlewares. */
  public scope<SubPrefix extends string>(subPrefix: SubPrefix): ScopedHttpClient<`${Prefix}${SubPrefix}`> {
    const combined = joinPathPrefix(this.pathPrefix, subPrefix) as `${Prefix}${SubPrefix}`;
    return new ScopedHttpClient(this.parent, combined, this.middlewares);
  }
}

/**
 * Configurable HTTP module for root (`HttpModule.forRoot(...)`) and feature (`HttpModule.forFeature(...)`) modules.
 */
export class HttpModule {
  public static forRoot(config: HttpModuleConfig): ModuleWithProviders {
    if (config.schema && config.schemaUrl) {
      throw new Error('[yaffa/http] HttpModule.forRoot() accepts either `schema` or `schemaUrl`, not both.');
    }
    @Module({
      providers: [
        { provide: HTTP_MODULE_CONFIG, useValue: config },
        {
          provide: HttpClientImpl,
          useFactory: () => {
            const client = new HttpClientImpl();
            client.configure({
              baseUrl: config.baseUrl,
              headers: config.headers,
              credentials: config.credentials,
            });
            if (config.middlewares) {
              for (const mw of config.middlewares) {
                client.addRequestInterceptor(mw);
              }
            }
            if (config.responseMiddlewares) {
              for (const rmw of config.responseMiddlewares) {
                client.addResponseInterceptor(rmw);
              }
            }
            if (config.schema) {
              client.useSchema(config.schema, { mode: config.schemaMode ?? 'strict' });
            } else if (config.schemaUrl) {
              void client.useSchemaFromUrl(config.schemaUrl, { mode: config.schemaMode ?? 'strict' });
            }
            return client;
          },
        },
      ],
    })
    class ConfiguredHttpModule {}

    return { ngModule: ConfiguredHttpModule };
  }

  /**
   * Configures a feature-level scoped HTTP client targeting `config.path` with optional extra middlewares.
   * Registers the scoped client under `config.token` (or `ScopedHttpClient` by default).
   */
  public static forFeature<Prefix extends string>(config: HttpFeatureConfig<Prefix>): ModuleWithProviders {
    const provideToken = config.token ?? ScopedHttpClient;
    @Module({
      providers: [
        {
          provide: provideToken,
          useFactory: () => {
            const rootClient = Injector.resolve(HttpClientImpl);
            return new ScopedHttpClient(rootClient, config.path, config.middlewares ?? []);
          },
        },
      ],
    })
    class FeatureHttpModule {}

    return { ngModule: FeatureHttpModule };
  }
}
