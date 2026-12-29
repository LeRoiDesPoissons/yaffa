import { InjectionToken } from '../core/di';
import { Module } from '../core/module/decorators';
import type { ModuleWithProviders } from '../core/module/types';
import type { HttpClient } from './http-client';
import { HttpClient as HttpClientImpl } from './http-client';
import type { ApiSchemaValidationMode, OpenApiDocument } from './schema/openapi-schema';
import type { CacheKey, HttpRequestOptions } from './types';

/**
 * Module-augmentation interface populated by `yaffa api:sync <openapi.json>`.
 * Keys are API route paths (e.g. `'/users'`, `'/users/{id}'`).
 */
export interface YaffaApiRoutes {}

/**
 * Resolves to the relative sub-paths under `Prefix` when `YaffaApiRoutes` is populated,
 * or `string` when no schema types have been generated yet.
 *
 * Example: if `YaffaApiRoutes` has `'/users'`, `'/users/{id}'`, `'/items'`,
 * then `ScopedApiPath<'/users'>` is `'' | '/' | '/{id}'`.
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
  /** Validation mode when `schema` or `schemaUrl` is provided (defaults to `'strict'`). */
  schemaMode?: ApiSchemaValidationMode;
} & OpenApiSchemaSource;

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
 * Shares the root client's `baseUrl`, headers, interceptors, cache, and OpenAPI schema,
 * while prefixing all relative paths with `Prefix` and narrowing TypeScript route autocomplete
 * to only routes under `Prefix`.
 */
export class ScopedHttpClient<Prefix extends string = string> {
  constructor(
    private readonly parent: HttpClient,
    public readonly pathPrefix: Prefix
  ) {}

  public get<T = unknown>(url: ScopedApiPath<Prefix>, options?: HttpRequestOptions): Promise<T> {
    return this.parent.get<T>(joinPathPrefix(this.pathPrefix, url), options);
  }

  public post<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    return this.parent.post<T>(joinPathPrefix(this.pathPrefix, url), body, options);
  }

  public put<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    return this.parent.put<T>(joinPathPrefix(this.pathPrefix, url), body, options);
  }

  public patch<T = unknown>(url: ScopedApiPath<Prefix>, body?: unknown, options?: HttpRequestOptions): Promise<T> {
    return this.parent.patch<T>(joinPathPrefix(this.pathPrefix, url), body, options);
  }

  public delete<T = unknown>(url: ScopedApiPath<Prefix>, options?: HttpRequestOptions): Promise<T> {
    return this.parent.delete<T>(joinPathPrefix(this.pathPrefix, url), options);
  }

  public invalidateCache(matcher: CacheKey | RegExp): void {
    this.parent.invalidateCache(matcher);
  }

  /** Creates a deeper path-scoped client under this prefix. */
  public scope<SubPrefix extends string>(subPrefix: SubPrefix): ScopedHttpClient<`${Prefix}${SubPrefix}`> {
    const combined = joinPathPrefix(this.pathPrefix, subPrefix) as `${Prefix}${SubPrefix}`;
    return new ScopedHttpClient(this.parent, combined);
  }
}

/**
 * Configurable HTTP module for root `@Module({ imports: [HttpModule.forRoot(...)] })`.
 * Configures a shared `HttpClient` with `baseUrl`, default headers, and optional OpenAPI 3.x schema validation.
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
            });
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
}
