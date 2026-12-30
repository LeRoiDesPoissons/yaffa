import { batch, Injectable, ref, toSignal } from '../core';
import type { Ref, ToSignalOptions } from '../core';
import { recordDevToolsRequest } from '../core/devtools/history';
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

export interface WsBindStoreOptions {
  /**
   * Optional batching window in milliseconds (e.g. `50`).
   * Buffers incoming messages during the window to prevent flooding the store and UI
   * during high-throughput sessions (such as busy chat rooms).
   */
  batchMs?: number;
  /** Flush the batch early if this many messages accumulate (defaults to `100`). */
  maxBatchSize?: number;
  /**
   * How buffered messages are dispatched when `batchMs` is set:
   * - `'single'` (default): dispatches each action inside a single `batch()` tick so components re-render once.
   * - `'array'`: invokes each event's action creator once with the array of buffered payloads (`payload[]`).
   */
  batchMode?: 'single' | 'array';
}

export interface StoreDispatchLike {
  dispatch(action: any): unknown;
}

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
  private activeRooms = new Set<string>();
  private nextRpcId = 1;
  private pendingRpc = new Map<
    string,
    { resolve: (val: any) => void; reject: (err: unknown) => void; timer: ReturnType<typeof setTimeout> }
  >();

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

    recordDevToolsRequest({
      kind: 'ws',
      method: 'SEND',
      url: `${this.url} [${event}]`,
      payload,
    });

    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(frame);
    } else {
      this.enqueueFrame(frame);
    }
  }

  private enqueueFrame(frame: string): void {
    const maxQueue = this.options.maxQueueSize ?? 100;
    if (maxQueue <= 0) return;
    while (this.queue.length >= maxQueue) {
      this.queue.shift();
    }
    this.queue.push(frame);
  }

  /**
   * Sends a request/response RPC message with a correlation `id` and resolves when the server
   * replies with a matching `id` envelope (or rejects after `timeoutMs`, default `10_000`).
   */
  public request<TRes = unknown, E extends RegisteredWsEvent = RegisteredWsEvent>(
    event: E,
    payload: WsSendPayload<E>,
    options: { timeoutMs?: number } = {}
  ): Promise<TRes> {
    this.validatorHook?.('send', event, payload);
    const id = `rpc_${this.nextRpcId++}`;
    const timeoutMs = options.timeoutMs ?? 10_000;
    const frame = JSON.stringify({ type: event, payload, id });

    recordDevToolsRequest({
      kind: 'ws',
      method: 'RPC',
      url: `${this.url} [${event}]`,
      payload,
    });

    return new Promise<TRes>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(id);
        reject(new Error(`[yaffa/ws] RPC request "${event}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pendingRpc.set(id, { resolve, reject, timer });

      if (this.socket && this.socket.readyState === WS_OPEN) {
        this.socket.send(frame);
      } else {
        this.queue.push(frame);
      }
    });
  }

  /**
   * Joins a room/channel and remembers it so it is automatically re-joined after reconnects.
   */
  public join(room: string): void {
    this.activeRooms.add(room);
    this.send('room:join' as RegisteredWsEvent, { room } as WsSendPayload<RegisteredWsEvent>);
  }

  /**
   * Leaves a room/channel and removes it from automatic reconnect re-joins.
   */
  public leave(room: string): void {
    this.activeRooms.delete(room);
    this.send('room:leave' as RegisteredWsEvent, { room } as WsSendPayload<RegisteredWsEvent>);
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

  /**
   * Bridges an inbound WebSocket event into a reactive `Ref` signal with automatic
   * component unmount cleanup.
   */
  public toSignal<E extends RegisteredWsEvent, R = WsReceivePayload<E>>(
    component: object | null | undefined,
    event: E,
    options: ToSignalOptions<WsReceivePayload<E>, R>
  ): Ref<R> {
    return toSignal(component, cb => this.on(event, cb), options);
  }

  /**
   * Bridges inbound WebSocket events directly into a Yaffa `Store` via an event-to-action map.
   * Supports optional time-window batching (`batchMs`) to prevent UI flooding during intense streams.
   * Returns an unsubscribe function that detaches all listeners and cancels any pending batch timer.
   */
  public bindStore(
    store: StoreDispatchLike,
    eventMap: Record<string, (payload: any) => any>,
    options: WsBindStoreOptions = {}
  ): () => void {
    const batchMs = options.batchMs ?? 0;
    const maxBatchSize = options.maxBatchSize ?? 100;
    const batchMode = options.batchMode ?? 'single';

    const unsubs: Array<() => void> = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const buffer = new Map<string, unknown[]>();
    let bufferedCount = 0;

    const flush = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (bufferedCount === 0) return;
      const entries = Array.from(buffer.entries());
      buffer.clear();
      bufferedCount = 0;

      batch(() => {
        for (const [event, payloads] of entries) {
          const actionCreator = eventMap[event];
          if (!actionCreator) continue;
          if (batchMode === 'array') {
            store.dispatch(actionCreator(payloads));
          } else {
            for (const p of payloads) {
              store.dispatch(actionCreator(p));
            }
          }
        }
      });
    };

    for (const [event, actionCreator] of Object.entries(eventMap)) {
      const unsub = this.on(event as RegisteredWsEvent, payload => {
        if (batchMs <= 0) {
          store.dispatch(actionCreator(payload));
          return;
        }
        let list = buffer.get(event);
        if (!list) {
          list = [];
          buffer.set(event, list);
        }
        list.push(payload);
        bufferedCount++;

        if (bufferedCount >= maxBatchSize) {
          flush();
        } else if (timer === null) {
          timer = setTimeout(flush, batchMs);
        }
      });
      unsubs.push(unsub);
    }

    return () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      buffer.clear();
      bufferedCount = 0;
      unsubs.forEach(fn => fn());
    };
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
      const wasReconnect = this.retryCount > 0;
      this.retryCount = 0;
      this.lastError.set(null);
      this.status.set('open');

      // Send handshake auth frame first on every open/reconnect
      const authFrame = this.options.handshakeAuth?.();
      if (authFrame) {
        const serialize =
          this.options.serialize ?? ((type: string, data: unknown) => JSON.stringify({ type, payload: data }));
        ws.send(serialize(authFrame.event ?? 'auth', authFrame.payload));
      }

      // Auto-resubscribe active rooms on reconnect
      if (wasReconnect && this.activeRooms.size > 0) {
        const serialize =
          this.options.serialize ?? ((type: string, data: unknown) => JSON.stringify({ type, payload: data }));
        for (const room of this.activeRooms) {
          ws.send(serialize('room:join', { room }));
        }
      }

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
              return { type: parsed.type, payload: parsed.payload, id: parsed.id };
            }
            return null;
          } catch {
            return null;
          }
        });

      const envelope = deserialize(raw);
      if (!envelope) return;

      recordDevToolsRequest({
        kind: 'ws',
        method: 'RECV',
        url: `${this.url} [${envelope.type}]`,
        response: envelope.payload,
      });

      if (envelope.id && this.pendingRpc.has(envelope.id)) {
        const pending = this.pendingRpc.get(envelope.id)!;
        clearTimeout(pending.timer);
        this.pendingRpc.delete(envelope.id);
        pending.resolve(envelope.payload);
        return;
      }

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
