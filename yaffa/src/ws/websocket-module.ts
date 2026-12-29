import { InjectionToken } from '../core/di';
import { Module } from '../core/module/decorators';
import type { ModuleWithProviders } from '../core/module/types';
import {
  createWsSchemaValidator,
  type ApiSchemaValidationMode,
  type OpenApiDocument,
} from '../http/schema/openapi-schema';
import type {
  RegisteredWsEvent,
  WebSocketConnectOptions,
  WsReceivePayload,
  WsSendPayload,
} from './types';
import { WebSocketClient } from './websocket-client';

/**
 * Extracts only the sub-event names under `Prefix` when `YaffaWsEvents` is populated,
 * or `string` when no WebSocket event map has been declared.
 *
 * Example: if `YaffaWsEvents` has `'chat:message'`, `'chat:typing'`, `'notifications:alert'`,
 * then `ScopedWsEvent<'chat:'>` is `'message' | 'typing'`.
 */
export type ScopedWsEvent<Prefix extends string> =
  string extends RegisteredWsEvent
    ? string
    : {
        [K in RegisteredWsEvent]: K extends `${Prefix}${infer Rest}` ? Rest : never;
      }[RegisteredWsEvent];

export interface WebSocketModuleConfig extends WebSocketConnectOptions {
  /** WebSocket server URL (e.g. `'wss://api.example.com/ws'`). */
  url: string;
  /** Optional OpenAPI 3.x document containing `x-yaffa-ws` channel definitions. */
  schema?: OpenApiDocument;
  /** Optional URL from which to fetch the OpenAPI 3.x JSON spec at runtime (e.g. `'/api/openapi.json'`). */
  schemaUrl?: string;
  /** Runtime validation mode for WebSocket payloads (defaults to `'strict'`). */
  schemaMode?: ApiSchemaValidationMode;
  /** Whether to immediately open the WebSocket connection on creation (defaults to `false`). */
  autoConnect?: boolean;
}

export const WS_MODULE_CONFIG = new InjectionToken<WebSocketModuleConfig>('WS_MODULE_CONFIG');

/**
 * A channel/prefix-scoped view over a root {@link WebSocketClient}.
 * Prefixes outbound `send()` and inbound `on()` / `bindComponent()` events with `Prefix`,
 * and narrows TypeScript autocomplete to only events under `Prefix`.
 */
export class ScopedWebSocketClient<Prefix extends string = string> {
  constructor(
    private readonly parent: WebSocketClient,
    public readonly channelPrefix: Prefix
  ) {}

  public send<E extends ScopedWsEvent<Prefix>>(
    event: E,
    payload: WsSendPayload<`${Prefix}${E}` & RegisteredWsEvent>
  ): void {
    this.parent.send(`${this.channelPrefix}${event}` as RegisteredWsEvent, payload as never);
  }

  public on<E extends ScopedWsEvent<Prefix>>(
    event: E,
    handler: (payload: WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>) => void
  ): () => void {
    return this.parent.on(`${this.channelPrefix}${event}` as RegisteredWsEvent, handler as never);
  }

  public bindComponent<E extends ScopedWsEvent<Prefix>>(
    component: object,
    event: E,
    handler: (payload: WsReceivePayload<`${Prefix}${E}` & RegisteredWsEvent>) => void
  ): () => void {
    return this.parent.bindComponent(
      component,
      `${this.channelPrefix}${event}` as RegisteredWsEvent,
      handler as never
    );
  }

  /** Creates a deeper channel-scoped client under this prefix. */
  public scope<SubPrefix extends string>(subPrefix: SubPrefix): ScopedWebSocketClient<`${Prefix}${SubPrefix}`> {
    return new ScopedWebSocketClient(this.parent, `${this.channelPrefix}${subPrefix}`);
  }
}

/**
 * Configurable WebSocket module for root `@Module({ imports: [WebSocketModule.forRoot(...)] })`.
 * Configures a shared `WebSocketClient` with URL, reconnect/heartbeat options, and optional OpenAPI `x-yaffa-ws` schema validation.
 */
export class WebSocketModule {
  public static forRoot(config: WebSocketModuleConfig): ModuleWithProviders {
    @Module({
      providers: [
        { provide: WS_MODULE_CONFIG, useValue: config },
        {
          provide: WebSocketClient,
          useFactory: () => {
            const { url, schema, schemaUrl, schemaMode, autoConnect, ...connectOpts } = config;
            const client = new WebSocketClient();
            if (schema) {
              client.setSchemaValidator(createWsSchemaValidator(schema, schemaMode ?? 'strict'));
            } else if (schemaUrl && typeof fetch !== 'undefined') {
              void fetch(schemaUrl, { headers: { Accept: 'application/json' } })
                .then(res => (res.ok ? (res.json() as Promise<OpenApiDocument>) : null))
                .then(doc => {
                  if (doc) client.setSchemaValidator(createWsSchemaValidator(doc, schemaMode ?? 'strict'));
                })
                .catch(err => {
                  console.warn(`[yaffa/ws] Failed to fetch OpenAPI schema from ${schemaUrl}:`, err);
                });
            }
            if (autoConnect) {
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
}
