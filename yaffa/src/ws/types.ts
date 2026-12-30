export type WebSocketStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface WsEnvelope<T = unknown> {
  type: string;
  payload: T;
  /** Optional correlation ID used by `WebSocketClient.request()` RPC calls. */
  id?: string;
  /** Optional RPC error payload returned by the server for a correlated `request()`. */
  error?: unknown;
}

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
}

export type WebSocketConstructorLike = new (url: string, protocols?: string | string[]) => WebSocketLike;

export interface WebSocketConnectOptions {
  protocols?: string | string[];
  /** Enable automatic reconnect with exponential backoff (defaults to `true`). */
  reconnect?: boolean;
  /** Maximum reconnect attempts (defaults to `10`). */
  maxRetries?: number;
  /** Initial reconnect delay in milliseconds (defaults to `500`). */
  reconnectDelayMs?: number;
  /** Maximum reconnect delay cap in milliseconds (defaults to `30_000`). */
  maxReconnectDelayMs?: number;
  /** Optional heartbeat ping interval in milliseconds. */
  heartbeatIntervalMs?: number;
  /** Maximum number of outbound messages to queue while disconnected (oldest dropped when exceeded; defaults to `100`). */
  maxQueueSize?: number;
  /** Custom outbound serializer (defaults to `JSON.stringify({ type, payload })`). */
  serialize?: (type: string, payload: unknown) => string;
  /** Custom inbound deserializer (defaults to parsing `{ type, payload }` JSON). */
  deserialize?: (raw: string) => WsEnvelope | null;
  /** Optional WebSocket constructor override (useful in Node or unit tests). */
  WebSocketImpl?: WebSocketConstructorLike;
  /**
   * Optional handshake auth callback invoked automatically on every `open` (including reconnects)
   * before queued messages and room re-joins are flushed.
   */
  handshakeAuth?: () => { event?: string; payload: unknown } | null | undefined;
}

declare global {
  /**
   * Augmented by Yaffa's OpenAPI/WebSocket schema generator (`src/yaffa-api.d.ts`)
   * to provide compile-time typed `WebSocketClient.send()` and `on()` channels.
   */
  interface YaffaWsRegistry {}
}

export type RegisteredWsEvent = keyof YaffaWsRegistry extends never ? string : keyof YaffaWsRegistry & string;

export type WsSendPayload<E extends string> = E extends keyof YaffaWsRegistry
  ? YaffaWsRegistry[E] extends { send: infer S }
    ? S
    : unknown
  : unknown;

export type WsReceivePayload<E extends string> = E extends keyof YaffaWsRegistry
  ? YaffaWsRegistry[E] extends { receive: infer R }
    ? R
    : unknown
  : unknown;
