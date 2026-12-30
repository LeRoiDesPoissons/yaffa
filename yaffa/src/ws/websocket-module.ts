import { Injector, InjectionToken, toSignal } from '../core';
import type { ReadonlyRef, ToSignalOptions } from '../core';
import { Module } from '../core/module/decorators';
import type { ModuleWithProviders } from '../core/module/types';
import type { OpenApiSchemaSource } from '../http/http-module';
import {
  createWsSchemaValidator,
  type ApiSchemaValidationMode,
  type OpenApiDocument,
} from '../http/schema/openapi-schema';
import type { WsMessageContext, WsMiddleware } from './middleware';
import type {
  RegisteredWsEvent,
  WebSocketConnectOptions,
  WsReceivePayload,
  WsSendPayload,
} from './types';
import { WebSocketClient, type StoreDispatchLike, type WsBindStoreOptions } from './websocket-client';

/**
 * Extracts only the sub-event names under `Prefix` when `YaffaWsRegistry` is populated,
 * or `string` when no WebSocket event map has been declared.
 */
export type ScopedWsEvent<Prefix extends string> =
  string extends RegisteredWsEvent
    ? string
    : {
        [K in RegisteredWsEvent]: K extends `${Prefix}${infer Rest}` ? Rest : never;
      }[RegisteredWsEvent];

export type WebSocketModuleConfig = WebSocketConnectOptions & {
  /** WebSocket server URL (e.g. `'wss://api.example.com/ws'`). */
  url: string;
  /** Runtime validation mode for WebSocket payloads (defaults to `'strict'`). */
  schemaMode?: ApiSchemaValidationMode;
  /** Whether to immediately open the WebSocket connection on creation (defaults to `false`). */
  autoConnect?: boolean;
  /** Global WebSocket middlewares (e.g. `[wsBearerAuth(() => token)]`). */
  middlewares?: WsMiddleware<any, any>[];
} & OpenApiSchemaSource;

export interface WebSocketFeatureConfig<Prefix extends string = string> {
  /** Channel/event prefix for all WebSocket messages in this feature (e.g. `'chat:'`). */
  channel: Prefix;
  /** Extra middlewares applied only to messages sent/received through this feature's scoped client. */
  middlewares?: WsMiddleware<any, any>[];
  /** Optional custom `InjectionToken` under which to register the feature's `ScopedWebSocketClient`. */
  token?: InjectionToken<ScopedWebSocketClient<Prefix>>;
}

export const WS_MODULE_CONFIG = new InjectionToken<WebSocketModuleConfig>('WS_MODULE_CONFIG');

function runWsMiddlewares(
  middlewares: WsMiddleware<any, any>[],
  initial: WsMessageContext
): WsMessageContext {
  let ctx = initial;
  for (const mw of middlewares) {
    ctx = mw(ctx);
  }
  return ctx;
}

/**
 * A channel/prefix-scoped view over a root {@link WebSocketClient}.
 * Prefixes outbound `send()` and inbound `on()` / `bindComponent()` events with `Prefix`,
 * runs feature/service-level middlewares, and narrows TypeScript autocomplete to events under `Prefix`.
 */
export class ScopedWebSocketClient<Prefix extends string = string> {
  private readonly middlewares: WsMiddleware<any, any>[];

  constructor(
    private readonly parent: WebSocketClient,
    public readonly channelPrefix: Prefix,
    middlewares: WsMiddleware<any, any>[] = []
  ) {
    this.middlewares = [...middlewares];
  }

  /**
   * Returns a new scoped WebSocket client with additional service-level middlewares appended.
   */
  public use(...middlewares: WsMiddleware<any, any>[]): ScopedWebSocketClient<Prefix> {
    return new ScopedWebSocketClient(this.parent, this.channelPrefix, [...this.middlewares, ...middlewares]);
  }

  public send<E extends ScopedWsEvent<Prefix>>(
    event: E,
    payload: WsSendPayload<`${Prefix}${E}` & RegisteredWsEvent>
  ): void {
    const fullEvent = `${this.channelPrefix}${event}`;
    const ctx = runWsMiddlewares(this.middlewares, { direction: 'send', event: fullEvent, payload });
    this.parent.send(ctx.event as RegisteredWsEvent, ctx.payload as never);
  }

  public on<E extends ScopedWsEvent<Prefix>>(
    event: E,
    handler: (payload: WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>) => void
  ): () => void {
    const fullEvent = `${this.channelPrefix}${event}`;
    return this.parent.on(fullEvent as RegisteredWsEvent, (rawPayload: unknown) => {
      const ctx = runWsMiddlewares(this.middlewares, {
        direction: 'receive',
        event: fullEvent,
        payload: rawPayload,
      });
      handler(ctx.payload as never);
    });
  }

  public bindComponent<E extends ScopedWsEvent<Prefix>>(
    component: object,
    event: E,
    handler: (payload: WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>) => void
  ): () => void {
    const fullEvent = `${this.channelPrefix}${event}`;
    return this.parent.bindComponent(component, fullEvent as RegisteredWsEvent, (rawPayload: unknown) => {
      const ctx = runWsMiddlewares(this.middlewares, {
        direction: 'receive',
        event: fullEvent,
        payload: rawPayload,
      });
      handler(ctx.payload as never);
    });
  }

  /**
   * Bridges a scoped inbound WebSocket event into a reactive `Ref` signal with automatic
   * component unmount cleanup.
   */
  public toSignal<
    E extends ScopedWsEvent<Prefix>,
    R = WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>
  >(
    component: object | null | undefined,
    event: E,
    options: ToSignalOptions<WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>, R>
  ): ReadonlyRef<R> & { dispose: () => void } {
    return toSignal(component, cb => this.on(event, cb), options);
  }

  /**
   * Bridges scoped inbound WebSocket events directly into a Yaffa `Store` with optional batching (`batchMs`).
   * Automatically prefixes each key in `eventMap` with `this.channelPrefix`.
   */
  public bindStore(
    store: StoreDispatchLike,
    eventMap: Partial<Record<ScopedWsEvent<Prefix>, (payload: any) => any>>,
    options: WsBindStoreOptions = {}
  ): () => void {
    const prefixed: Record<string, (payload: any) => any> = {};
    for (const [event, creator] of Object.entries(eventMap)) {
      if (creator) {
        const fullEvent = `${this.channelPrefix}${event}`;
        prefixed[fullEvent] = (rawPayload: unknown) => {
          if (options.batchMode === 'array' && Array.isArray(rawPayload)) {
            const transformed = rawPayload.map(item =>
              runWsMiddlewares(this.middlewares, {
                direction: 'receive',
                event: fullEvent,
                payload: item,
              }).payload
            );
            return creator(transformed);
          }
          const ctx = runWsMiddlewares(this.middlewares, {
            direction: 'receive',
            event: fullEvent,
            payload: rawPayload,
          });
          return creator(ctx.payload);
        };
      }
    }
    return this.parent.bindStore(store, prefixed, options);
  }

  /** Creates a deeper channel-scoped client under this prefix, inheriting this client's middlewares. */
  public scope<SubPrefix extends string>(subPrefix: SubPrefix): ScopedWebSocketClient<`${Prefix}${SubPrefix}`> {
    return new ScopedWebSocketClient(this.parent, `${this.channelPrefix}${subPrefix}`, this.middlewares);
  }
}

/**
 * Configurable WebSocket module for root (`WebSocketModule.forRoot(...)`) and feature (`WebSocketModule.forFeature(...)`) modules.
 */
export class WebSocketModule {
  public static forRoot(config: WebSocketModuleConfig): ModuleWithProviders {
    if (config.schema && config.schemaUrl) {
      throw new Error('[yaffa/ws] WebSocketModule.forRoot() accepts either `schema` or `schemaUrl`, not both.');
    }
    @Module({
      providers: [
        { provide: WS_MODULE_CONFIG, useValue: config },
        {
          provide: WebSocketClient,
          useFactory: () => {
            const { url, schema, schemaUrl, schemaMode, autoConnect, middlewares, ...connectOpts } = config;
            const client = new WebSocketClient();
            if (middlewares && middlewares.length > 0) {
              client.useMiddleware(...middlewares);
            }
            if (schema) {
              client.setSchemaValidator(createWsSchemaValidator(schema, schemaMode ?? 'strict'));
              if (autoConnect) {
                client.connect(url, connectOpts);
              }
            } else if (schemaUrl && typeof fetch !== 'undefined') {
              const schemaReady = fetch(schemaUrl, { headers: { Accept: 'application/json' } })
                .then(res => (res.ok ? (res.json() as Promise<OpenApiDocument>) : null))
                .then(doc => {
                  if (doc) client.setSchemaValidator(createWsSchemaValidator(doc, schemaMode ?? 'strict'));
                })
                .catch(err => {
                  console.warn(`[yaffa/ws] Failed to fetch OpenAPI schema from ${schemaUrl}:`, err);
                });
              if (autoConnect) {
                void schemaReady.finally(() => {
                  client.connect(url, connectOpts);
                });
              }
            } else if (autoConnect) {
              client.connect(url, connectOpts);
            }
            return client;
          },
        },
      ],
    })
    class ConfiguredWebSocketModule {}

    return { ngModule: ConfiguredWebSocketModule };
  }

  /**
   * Configures a feature-level scoped WebSocket client targeting `config.channel` with optional extra middlewares.
   * Inherits any global middlewares configured in `WebSocketModule.forRoot()`.
   */
  public static forFeature<Prefix extends string>(config: WebSocketFeatureConfig<Prefix>): ModuleWithProviders {
    const provideToken = config.token ?? ScopedWebSocketClient;
    @Module({
      providers: [
        {
          provide: provideToken,
          useFactory: () => {
            const rootClient = Injector.resolve(WebSocketClient);
            return new ScopedWebSocketClient(rootClient, config.channel, config.middlewares ?? []);
          },
        },
      ],
    })
    class FeatureWebSocketModule {}

    return { ngModule: FeatureWebSocketModule };
  }
}
