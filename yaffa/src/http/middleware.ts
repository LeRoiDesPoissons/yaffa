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

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isAllowedOrigin(url: string, allowedOrigins?: string[]): boolean {
  const trimmed = (url || '').trim();
  if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('//')) {
    return true;
  }
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : 'http://localhost';
    const targetOrigin = new URL(trimmed, base).origin;
    if (allowedOrigins && allowedOrigins.length > 0) {
      return allowedOrigins.includes(targetOrigin);
    }
    if (typeof window !== 'undefined' && window.location?.origin && /^https?:/i.test(window.location.origin)) {
      return targetOrigin === window.location.origin;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Attaches an `Authorization: Bearer <token>` header to outgoing HTTP requests.
 * Only attaches on same-origin or explicitly allowed origins by default.
 */
export function bearerAuth(
  getToken: () => string | null | undefined | Promise<string | null | undefined>,
  options: { headerName?: string; allowedOrigins?: string[] } = {}
): HttpMiddleware {
  const headerName = options.headerName ?? 'Authorization';
  return async config => {
    if (!isAllowedOrigin(config.url, options.allowedOrigins)) return config;
    const token = await getToken();
    if (!token) return config;
    return {
      ...config,
      headers: {
        ...config.headers,
        [headerName]: `Bearer ${token}`,
      },
    };
  };
}

function encodeBase64Utf8(str: string): string {
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  return Buffer.from(str, 'utf-8').toString('base64');
}

function decodeBase64Utf8(b64: string): string {
  if (typeof TextDecoder !== 'undefined' && typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  return Buffer.from(b64, 'base64').toString('utf-8');
}

/**
 * Attaches an `Authorization: Basic <base64>` header to outgoing HTTP requests (UTF-8 safe).
 */
export function basicAuth(
  username: string,
  password: string,
  options: { allowedOrigins?: string[] } = {}
): HttpMiddleware {
  const encoded = encodeBase64Utf8(`${username}:${password}`);
  return config => {
    if (!isAllowedOrigin(config.url, options.allowedOrigins)) return config;
    return {
      ...config,
      headers: {
        ...config.headers,
        Authorization: `Basic ${encoded}`,
      },
    };
  };
}

/**
 * Attaches an API key header (defaults to `X-API-Key`) to outgoing HTTP requests.
 */
export function apiKeyAuth(
  keyOrGetter: string | (() => string | null | undefined | Promise<string | null | undefined>),
  headerName = 'X-API-Key',
  options: { allowedOrigins?: string[] } = {}
): HttpMiddleware {
  return async config => {
    if (FORBIDDEN_KEYS.has(headerName)) return config;
    if (!isAllowedOrigin(config.url, options.allowedOrigins)) return config;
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
 * as `headerName` (default `'X-XSRF-TOKEN'`) on same-origin mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
 */
export function xsrfMiddleware(
  options: { cookieName?: string; headerName?: string; allowedOrigins?: string[] } = {}
): HttpMiddleware {
  const cookieName = options.cookieName ?? 'XSRF-TOKEN';
  const headerName = options.headerName ?? 'X-XSRF-TOKEN';
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

  return config => {
    if (safeMethods.has(config.method.toUpperCase())) return config;
    if (!isAllowedOrigin(config.url, options.allowedOrigins)) return config;
    if (typeof document === 'undefined' || !document.cookie) return config;

    const prefix = `${cookieName}=`;
    const match = document.cookie
      .split(';')
      .map(c => c.trim())
      .find(c => c.startsWith(prefix));
    if (!match) return config;

    let token: string;
    try {
      token = decodeURIComponent(match.slice(prefix.length));
    } catch {
      token = match.slice(prefix.length);
    }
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
  allowedOrigins?: string[];
}): (
  response: Response,
  config?: HttpRequestConfig,
  retry?: (overrideHeaders?: Record<string, string>) => Promise<Response>
) => Promise<Response> {
  const headerName = options.headerName ?? 'Authorization';
  const tokenPrefix = options.tokenPrefix ?? 'Bearer ';
  let pendingRefresh: Promise<string | null | undefined> | null = null;

  return async (
    response: Response,
    config?: HttpRequestConfig,
    retry?: (overrideHeaders?: Record<string, string>) => Promise<Response>
  ): Promise<Response> => {
    if (response.status !== 401 || (!response.url && !retry)) return response;

    const targetUrl = config?.url || response.url;
    if (targetUrl && !isAllowedOrigin(targetUrl, options.allowedOrigins)) {
      return response;
    }

    if (!pendingRefresh) {
      pendingRefresh = options.refreshToken().finally(() => {
        pendingRefresh = null;
      });
    }

    const newToken = await pendingRefresh;
    if (!newToken) return response;

    const authHeaders = { [headerName]: `${tokenPrefix}${newToken}` };
    if (retry) {
      return retry(authHeaders);
    }

    return fetch(response.url, { headers: authHeaders });
  };
}


/**
 * Decodes the JSON payload of a JWT without verifying its signature (client-side inspection only, UTF-8 safe).
 */
export function decodeJwtPayload<T extends Record<string, unknown> = Record<string, unknown>>(
  token: string
): T | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = decodeBase64Utf8(padded);
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

/**
 * Returns `true` if the JWT has an `exp` claim that is expired (or within `skewSeconds` of expiring).
 */
export function isJwtExpired(token: string, skewSeconds = 30): boolean {
  const payload = decodeJwtPayload<{ exp?: number }>(token);
  if (!payload || typeof payload.exp !== 'number') return false;
  return Date.now() / 1000 >= payload.exp - skewSeconds;
}

/**
 * JWT authentication strategy.
 * Reads a token from `getToken` (or `localStorage[storageKey]`), proactively refreshes it
 * when `isJwtExpired()` is true (deduplicating concurrent refreshes), and attaches
 * `Authorization: Bearer <token>`.
 */
export function jwtAuth(options: {
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  storageKey?: string;
  refreshToken?: () => Promise<string | null | undefined>;
  skewSeconds?: number;
  headerName?: string;
  allowedOrigins?: string[];
}): HttpMiddleware {
  const headerName = options.headerName ?? 'Authorization';
  const skewSeconds = options.skewSeconds ?? 30;
  let pendingRefresh: Promise<string | null | undefined> | null = null;

  return async config => {
    if (!isAllowedOrigin(config.url, options.allowedOrigins)) return config;
    let token = options.getToken
      ? await options.getToken()
      : options.storageKey && typeof localStorage !== 'undefined'
        ? localStorage.getItem(options.storageKey)
        : null;

    if (token && options.refreshToken && isJwtExpired(token, skewSeconds)) {
      if (!pendingRefresh) {
        pendingRefresh = options.refreshToken().finally(() => {
          pendingRefresh = null;
        });
      }
      const refreshed = await pendingRefresh;
      token = refreshed ?? null;
      if (token && options.storageKey && typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(options.storageKey, token);
        } catch {
          // Ignore storage quota/security errors
        }
      }
    }

    if (!token) return config;
    return {
      ...config,
      headers: {
        ...config.headers,
        [headerName]: `Bearer ${token}`,
      },
    };
  };
}

/**
 * OAuth2 / OIDC authentication strategy returning both a `requestMiddleware` (Bearer attachment)
 * and a `responseMiddleware` (deduplicated 401 refresh & replay with optional `onAuthFailure` hook).
 */
export function oauth2Auth(options: {
  getAccessToken: () => string | null | undefined | Promise<string | null | undefined>;
  refreshAccessToken: () => Promise<string | null | undefined>;
  onAuthFailure?: () => void;
  headerName?: string;
  allowedOrigins?: string[];
}) {
  const headerName = options.headerName ?? 'Authorization';
  const requestMiddleware = bearerAuth(options.getAccessToken, {
    headerName,
    allowedOrigins: options.allowedOrigins,
  });
  const responseMiddleware = refreshAuthInterceptor({
    headerName,
    allowedOrigins: options.allowedOrigins,
    refreshToken: async () => {
      try {
        const next = await options.refreshAccessToken();
        if (!next) options.onAuthFailure?.();
        return next;
      } catch (err) {
        options.onAuthFailure?.();
        throw err;
      }
    },
  });
  return { requestMiddleware, responseMiddleware };
}

/**
 * Cookie-session authentication strategy (combines XSRF cookie protection for cookie-based backends).
 */
export function cookieSessionAuth(
  options: { cookieName?: string; headerName?: string } = {}
): HttpMiddleware {
  return xsrfMiddleware(options);
}
