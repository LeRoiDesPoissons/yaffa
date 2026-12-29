import { Injectable, ref } from '../core';
import { ScopedWebSocketClient } from './websocket-module';
import type {
  RegisteredWsEvent,
  WebSocketConnectOptions,
  WebSocketConstructorLike,
  WebSocketLike,
  WebSocketStatus,
  WsEnvelope,
  WsReceivePayload,
  WsSendPayload
} from './types';

const WS_OPEN = 1;

export type WsValidatorHook = (direction: 'send' | 'receive', event: string, payload: unknown) => void;

/**
 * Injectable WebSocket client (`@leroidespoissons/yaffa/ws`) with reactive connection status,
 * automatic exponential-backoff reconnect, outbound message queueing, typed event channels,
 * and automatic component unmount cleanup.
 */
@Injectable()
export class WebSocketClient {
  public readonly status = ref<WebSocketStatus>('idle');
  public readonly lastError = ref<unknown>(null);

  private socket: WebSocketLike | null = null;
  private url = '';
  private options: WebSocketConnectOptions = {};
  private queue: string[] = [];
  private listeners = new Map<string, Set<(payload: any) => void>>();
  private rawListeners = new Set<(raw: string) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retryCount = 0;
  private manuallyClosed = false;
  private validatorHook: WsValidatorHook | null = null;

  /** Registers an optional runtime schema validator hook (used by `@leroidespoissons/yaffa/http` API schema integration). */
  public setSchemaValidator(hook: WsValidatorHook | null): void {
    this.validatorHook = hook;
  }

  /** Opens a WebSocket connection to `url` and begins flushing queued messages once open. */
  public connect(url: string, options: WebSocketConnectOptions = {}): void {
    this.disconnect();
    this.url = url;
    this.options = options;
    this.manuallyClosed = false;
    this.retryCount = 0;
    this.openSocket();
  }

  /** Closes the active WebSocket connection and cancels any pending reconnect/heartbeat timers. */
  public disconnect(code?: number, reason?: string): void {
    this.manuallyClosed = true;
    this.clearTimers();
    if (this.socket) {
      try {
        this.socket.close(code, reason);
      } catch {
        // Ignore close errors
      }
      this.socket = null;
    }
    this.status.set('closed');
  }

  /**
   * Sends a typed event message to the server. If the socket is not yet open,
   * the serialized message is queued and flushed automatically on `open`.
   */
  public send<E extends RegisteredWsEvent>(event: E, payload: WsSendPayload<E>): void {
    this.validatorHook?.('send', event, payload);
    const serialize =
      this.options.serialize ?? ((type: string, data: unknown) => JSON.stringify({ type, payload: data }));
    const frame = serialize(event, payload);

    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(frame);
    } else {
      this.queue.push(frame);
    }
  }

  /** Subscribes to a typed inbound event; returns an unsubscribe function. */
  public on<E extends RegisteredWsEvent>(
    event: E,
    handler: (payload: WsReceivePayload<E>) => void
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) this.listeners.delete(event);
    };
  }

  /**
   * Returns a channel/prefix-scoped WebSocket client that automatically prefixes
   * `send()`, `on()`, and `bindComponent()` events with `channelPrefix` and narrows
   * TypeScript autocomplete to events under that prefix.
   */
  public scope<Prefix extends string>(channelPrefix: Prefix): ScopedWebSocketClient<Prefix> {
    return new ScopedWebSocketClient(this, channelPrefix);
  }

  /** Subscribes to raw inbound message frames; returns an unsubscribe function. */
  public onMessage(handler: (raw: string) => void): () => void {
    this.rawListeners.add(handler);
    return () => this.rawListeners.delete(handler);
  }

  /**
   * Subscribes a Yaffa component to an inbound event, automatically unsubscribing on unmount
   * and triggering a batched DOM update after `handler` runs.
   */
  public bindComponent<E extends RegisteredWsEvent>(
    component: object,
    event: E,
    handler: (payload: WsReceivePayload<E>) => void
  ): () => void {
    const target = component as {
      __registerCleanup?: (fn: () => void) => void;
      __triggerUpdate?: () => void;
    };
    const unsub = this.on(event, payload => {
      handler(payload);
      target.__triggerUpdate?.();
    });
    target.__registerCleanup?.(unsub);
    return unsub;
  }

  private openSocket(): void {
    const WsCtor: WebSocketConstructorLike | undefined =
      this.options.WebSocketImpl ??
      (typeof WebSocket !== 'undefined' ? (WebSocket as unknown as WebSocketConstructorLike) : undefined);

    if (!WsCtor) {
      const err = new Error('[yaffa/ws] WebSocket is not available in this environment.');
      this.lastError.set(err);
      this.status.set('closed');
      return;
    }

    this.status.set(this.retryCount > 0 ? 'reconnecting' : 'connecting');
    const ws = new WsCtor(this.url, this.options.protocols);
    this.socket = ws;

    ws.addEventListener('open', () => {
      if (this.socket !== ws) return;
      this.retryCount = 0;
      this.lastError.set(null);
      this.status.set('open');
      this.flushQueue();
      this.startHeartbeat();
    });

    ws.addEventListener('message', (event: { data?: unknown }) => {
      if (this.socket !== ws) return;
      const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
      this.rawListeners.forEach(fn => fn(raw));

      const deserialize =
        this.options.deserialize ??
        ((text: string): WsEnvelope | null => {
          try {
            const parsed = JSON.parse(text) as Partial<WsEnvelope>;
            if (parsed && typeof parsed.type === 'string') {
              return { type: parsed.type, payload: parsed.payload };
            }
            return null;
          } catch {
            return null;
          }
        });

      const envelope = deserialize(raw);
      if (!envelope) return;
      this.validatorHook?.('receive', envelope.type, envelope.payload);
      const handlers = this.listeners.get(envelope.type);
      if (handlers) {
        for (const fn of Array.from(handlers)) {
          fn(envelope.payload);
        }
      }
    });

    ws.addEventListener('error', (err: unknown) => {
      if (this.socket !== ws) return;
      this.lastError.set(err);
    });

    ws.addEventListener('close', () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.clearHeartbeat();
      if (this.manuallyClosed) {
        this.status.set('closed');
        return;
      }
      const allowReconnect = this.options.reconnect ?? true;
      const maxRetries = this.options.maxRetries ?? 10;
      if (allowReconnect && this.retryCount < maxRetries) {
        const delay = (this.options.reconnectDelayMs ?? 500) * Math.pow(2, this.retryCount);
        this.retryCount++;
        this.status.set('reconnecting');
        this.reconnectTimer = setTimeout(() => this.openSocket(), delay);
      } else {
        this.status.set('closed');
      }
    });
  }

  private flushQueue(): void {
    if (!this.socket || this.socket.readyState !== WS_OPEN) return;
    while (this.queue.length > 0) {
      const msg = this.queue.shift()!;
      this.socket.send(msg);
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    const interval = this.options.heartbeatIntervalMs;
    if (!interval || interval <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WS_OPEN) {
        this.send('ping' as RegisteredWsEvent, {} as WsSendPayload<RegisteredWsEvent>);
      }
    }, interval);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
