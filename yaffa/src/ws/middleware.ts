import type { WsEnvelope } from './types';

export interface WsMessageContext<P = unknown> {
  direction: 'send' | 'receive';
  event: string;
  payload: P;
}

/**
 * A WebSocket middleware inspects or transforms outbound/inbound WebSocket envelopes.
 */
export type WsMiddleware<
  In extends WsMessageContext = WsMessageContext,
  Out extends WsMessageContext = In
> = (ctx: In) => Out;

/**
 * Composes a typed chain of WebSocket middlewares where each middleware's input type
 * is inferred from the previous middleware's return type.
 */
export function pipeWsMiddlewares<A extends WsMessageContext>(
  m1: WsMiddleware<WsMessageContext, A>
): [WsMiddleware<WsMessageContext, A>];
export function pipeWsMiddlewares<A extends WsMessageContext, B extends WsMessageContext>(
  m1: WsMiddleware<WsMessageContext, A>,
  m2: WsMiddleware<A, B>
): [WsMiddleware<WsMessageContext, A>, WsMiddleware<A, B>];
export function pipeWsMiddlewares<
  A extends WsMessageContext,
  B extends WsMessageContext,
  C extends WsMessageContext
>(
  m1: WsMiddleware<WsMessageContext, A>,
  m2: WsMiddleware<A, B>,
  m3: WsMiddleware<B, C>
): [WsMiddleware<WsMessageContext, A>, WsMiddleware<A, B>, WsMiddleware<B, C>];
export function pipeWsMiddlewares(
  ...middlewares: WsMiddleware<any, any>[]
): WsMiddleware<any, any>[] {
  return middlewares;
}

/**
 * Helper that appends a `?token=...` query parameter to a WebSocket URL for token-based auth.
 */
export function wsQueryTokenAuth(
  url: string,
  getToken: () => string | null | undefined,
  paramName = 'token'
): string {
  const token = getToken();
  if (!token) return url;
  const hashIdx = url.indexOf('#');
  const base = hashIdx === -1 ? url : url.slice(0, hashIdx);
  const hash = hashIdx === -1 ? '' : url.slice(hashIdx);
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}${encodeURIComponent(paramName)}=${encodeURIComponent(token)}${hash}`;
}

/**
 * WebSocket middleware that attaches a bearer token to every outbound message payload
 * (useful when the server authenticates per-message envelopes).
 */
export function wsBearerAuth(
  getToken: () => string | null | undefined
): WsMiddleware {
  return ctx => {
    if (ctx.direction !== 'send') return ctx;
    const token = getToken();
    if (!token || typeof ctx.payload !== 'object' || ctx.payload === null || Array.isArray(ctx.payload)) return ctx;
    return {
      ...ctx,
      payload: { ...(ctx.payload as Record<string, unknown>), token },
    };
  };
}

/**
 * WebSocket middleware that attaches an API key to every outbound message payload.
 */
export function wsApiKeyAuth(
  keyOrGetter: string | (() => string | null | undefined),
  fieldName = 'apiKey'
): WsMiddleware {
  return ctx => {
    if (ctx.direction !== 'send') return ctx;
    const key = typeof keyOrGetter === 'function' ? keyOrGetter() : keyOrGetter;
    if (!key || typeof ctx.payload !== 'object' || ctx.payload === null || Array.isArray(ctx.payload)) return ctx;
    return {
      ...ctx,
      payload: { ...(ctx.payload as Record<string, unknown>), [fieldName]: key },
    };
  };
}

export type { WsEnvelope };
