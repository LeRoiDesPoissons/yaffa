import type { HttpRequestConfig } from './types';

/**
 * An HTTP middleware transforms or enriches a request config before it is sent.
 * Returning a narrowed/enriched config allows downstream middlewares in `pipeMiddlewares()`
 * to see the added properties in TypeScript.
 */
export type HttpMiddleware<
  In extends HttpRequestConfig = HttpRequestConfig,
  Out extends HttpRequestConfig = In
> = (config: In) => Out | Promise<Out>;

/**
 * Composes a typed chain of HTTP middlewares where each middleware's input type
 * is inferred from the previous middleware's return type.
 */
export function pipeMiddlewares<A extends HttpRequestConfig>(
  m1: HttpMiddleware<HttpRequestConfig, A>
): [HttpMiddleware<HttpRequestConfig, A>];
export function pipeMiddlewares<A extends HttpRequestConfig, B extends HttpRequestConfig>(
  m1: HttpMiddleware<HttpRequestConfig, A>,
  m2: HttpMiddleware<A, B>
): [HttpMiddleware<HttpRequestConfig, A>, HttpMiddleware<A, B>];
export function pipeMiddlewares<
  A extends HttpRequestConfig,
  B extends HttpRequestConfig,
  C extends HttpRequestConfig
>(
  m1: HttpMiddleware<HttpRequestConfig, A>,
  m2: HttpMiddleware<A, B>,
  m3: HttpMiddleware<B, C>
): [HttpMiddleware<HttpRequestConfig, A>, HttpMiddleware<A, B>, HttpMiddleware<B, C>];
export function pipeMiddlewares<
  A extends HttpRequestConfig,
  B extends HttpRequestConfig,
  C extends HttpRequestConfig,
  D extends HttpRequestConfig
>(
  m1: HttpMiddleware<HttpRequestConfig, A>,
  m2: HttpMiddleware<A, B>,
  m3: HttpMiddleware<B, C>,
  m4: HttpMiddleware<C, D>
): [
  HttpMiddleware<HttpRequestConfig, A>,
  HttpMiddleware<A, B>,
  HttpMiddleware<B, C>,
  HttpMiddleware<C, D>
];
export function pipeMiddlewares(
  ...middlewares: HttpMiddleware<any, any>[]
): HttpMiddleware<any, any>[] {
  return middlewares;
}

/**
 * Attaches an `Authorization: Bearer <token>` header to outgoing HTTP requests.
 */
export function bearerAuth(
  getToken: () => string | null | undefined | Promise<string | null | undefined>
): HttpMiddleware {
  return async config => {
    const token = await getToken();
    if (!token) return config;
    return {
      ...config,
      headers: {
        ...config.headers,
        Authorization: `Bearer ${token}`,
      },
    };
  };
}

/**
 * Attaches an `Authorization: Basic <base64>` header to outgoing HTTP requests.
 */
export function basicAuth(username: string, password: string): HttpMiddleware {
  const encoded =
    typeof btoa === 'function'
      ? btoa(`${username}:${password}`)
      : Buffer.from(`${username}:${password}`, 'utf-8').toString('base64');
  return config => ({
    ...config,
    headers: {
      ...config.headers,
      Authorization: `Basic ${encoded}`,
    },
  });
}

/**
 * Attaches an API key header (defaults to `X-API-Key`) to outgoing HTTP requests.
 */
export function apiKeyAuth(
  keyOrGetter: string | (() => string | null | undefined | Promise<string | null | undefined>),
  headerName = 'X-API-Key'
): HttpMiddleware {
  return async config => {
    const key = typeof keyOrGetter === 'function' ? await keyOrGetter() : keyOrGetter;
    if (!key) return config;
    return {
      ...config,
      headers: {
        ...config.headers,
        [headerName]: key,
      },
    };
  };
}


/**
 * XSRF / CSRF cookie protection middleware (Angular-style).
 * Reads `cookieName` (default `'XSRF-TOKEN'`) from `document.cookie` and attaches it
 * as `headerName` (default `'X-XSRF-TOKEN'`) on mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
 */
export function xsrfMiddleware(
  options: { cookieName?: string; headerName?: string } = {}
): HttpMiddleware {
  const cookieName = options.cookieName ?? 'XSRF-TOKEN';
  const headerName = options.headerName ?? 'X-XSRF-TOKEN';
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

  return config => {
    if (safeMethods.has(config.method.toUpperCase())) return config;
    if (typeof document === 'undefined' || !document.cookie) return config;

    const prefix = `${cookieName}=`;
    const match = document.cookie
      .split(';')
      .map(c => c.trim())
      .find(c => c.startsWith(prefix));
    if (!match) return config;

    const token = decodeURIComponent(match.slice(prefix.length));
    return {
      ...config,
      headers: {
        ...config.headers,
        [headerName]: token,
      },
    };
  };
}

/**
 * Creates a deduplicated 401 token-refresh response interceptor.
 * When any response returns `401`, invokes `refreshToken()` once (deduplicating concurrent 401s)
 * and replays the original request with the new `Authorization: Bearer <token>` header.
 */
export function refreshAuthInterceptor(options: {
  refreshToken: () => Promise<string | null | undefined>;
  headerName?: string;
  tokenPrefix?: string;
}): (response: Response) => Promise<Response> {
  const headerName = options.headerName ?? 'Authorization';
  const tokenPrefix = options.tokenPrefix ?? 'Bearer ';
  let pendingRefresh: Promise<string | null | undefined> | null = null;

  return async (response: Response): Promise<Response> => {
    if (response.status !== 401 || !response.url) return response;

    if (!pendingRefresh) {
      pendingRefresh = options.refreshToken().finally(() => {
        pendingRefresh = null;
      });
    }

    const newToken = await pendingRefresh;
    if (!newToken) return response;

    return fetch(response.url, {
      headers: {
        [headerName]: `${tokenPrefix}${newToken}`,
      },
    });
  };
}
