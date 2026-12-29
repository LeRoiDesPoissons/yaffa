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
