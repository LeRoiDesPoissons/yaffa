import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Injector, InjectionToken, Module, registerModule, resetRegisteredModules } from '../core';
import {
  apiKeyAuth,
  bearerAuth,
  HttpClient,
  HttpModule,
  HTTP_MODULE_CONFIG,
  pipeMiddlewares,
  ScopedHttpClient,
} from './index';
import type { OpenApiDocument } from './schema/openapi-schema';
import {
  ScopedWebSocketClient,
  WebSocketClient,
  WebSocketModule,
  wsApiKeyAuth,
  wsBearerAuth,
  WS_MODULE_CONFIG,
} from '../ws';
import type { WebSocketLike } from '../ws';

class MockSocket implements WebSocketLike {
  public readyState = 0;
  public sent: string[] = [];
  private listeners = new Map<string, Set<(ev: unknown) => void>>();

  constructor(public url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  addEventListener(type: string, listener: (ev: unknown) => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: (ev: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string, ev: unknown = {}) {
    if (type === 'open') this.readyState = 1;
    this.listeners.get(type)?.forEach(fn => fn(ev));
  }
}

describe('HttpModule.forRoot & WebSocketModule.forRoot with path/channel scoping', () => {
  beforeEach(() => {
    resetRegisteredModules();
    Injector.clear();
  });

  it('configures root HttpClient with baseUrl + OpenAPI schema and supports scoped path clients', async () => {
    const schema: OpenApiDocument = {
      openapi: '3.0.3',
      paths: {
        '/api/users/{id}': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['id', 'name'],
                      properties: { id: { type: 'string' }, name: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    @Module({
      imports: [
        HttpModule.forRoot({
          baseUrl: '/api',
          headers: { 'X-App': 'yaffa-demo' },
          schema,
          schemaMode: 'strict',
        }),
      ],
    })
    class AppModule {}

    registerModule(AppModule);

    expect(Injector.resolve(HTTP_MODULE_CONFIG).baseUrl).toBe('/api');
    const http = Injector.resolve(HttpClient);
    const usersApi = http.scope('/users');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: '42', name: 'Ada' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const user = await usersApi.get<{ id: string; name: string }>('/42');
    expect(user).toEqual({ id: '42', name: 'Ada' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/users/42',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-App': 'yaffa-demo' }),
      })
    );

    vi.unstubAllGlobals();
  });

  it('configures root WebSocketClient with OpenAPI x-yaffa-ws schema and supports channel scoping', () => {
    let createdSocket: MockSocket | null = null;
    const MockCtor = class extends MockSocket {
      constructor(url: string) {
        super(url);
        createdSocket = this;
      }
    };

    const schema: OpenApiDocument = {
      openapi: '3.0.3',
      paths: {},
      'x-yaffa-ws': {
        'chat:message': {
          send: {
            type: 'object',
            required: ['text'],
            properties: { text: { type: 'string' } },
          },
        },
      },
    };

    @Module({
      imports: [
        WebSocketModule.forRoot({
          url: 'wss://example.test/ws',
          schema,
          schemaMode: 'strict',
          autoConnect: true,
          WebSocketImpl: MockCtor as unknown as new (url: string) => WebSocketLike,
        }),
      ],
    })
    class AppModule {}

    registerModule(AppModule);

    expect(Injector.resolve(WS_MODULE_CONFIG).url).toBe('wss://example.test/ws');
    const ws = Injector.resolve(WebSocketClient);
    createdSocket!.emit('open');

    const chatWs = ws.scope('chat:');
    const received: unknown[] = [];
    chatWs.on('message', payload => received.push(payload));

    chatWs.send('message', { text: 'hello' });
    expect(createdSocket!.sent).toContain(JSON.stringify({ type: 'chat:message', payload: { text: 'hello' } }));

    // Strict schema validation rejects invalid payload
    expect(() => chatWs.send('message', { wrong: 123 } as unknown as { text: string })).toThrow(/schema/i);

    // Inbound prefixed event dispatches to scoped listener
    createdSocket!.emit('message', {
      data: JSON.stringify({ type: 'chat:message', payload: { text: 'hi back' } }),
    });
    expect(received).toEqual([{ text: 'hi back' }]);
  });

  it('fetches OpenAPI schema dynamically from schemaUrl in HttpModule.forRoot', async () => {
    const schema: OpenApiDocument = {
      openapi: '3.0.3',
      paths: {
        '/api/items/{id}': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['id', 'title'],
                      properties: { id: { type: 'string' }, title: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/openapi.json') {
        return Promise.resolve(
          new Response(JSON.stringify(schema), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ id: '1' /* missing required title */ }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    @Module({
      imports: [
        HttpModule.forRoot({
          baseUrl: '/api',
          schemaUrl: '/api/openapi.json',
          schemaMode: 'strict',
        }),
      ],
    })
    class AppModule {}

    registerModule(AppModule);
    const itemsApi = Injector.resolve(HttpClient).scope('/items');

    await expect(itemsApi.get('/1')).rejects.toThrow(/validation failed/i);
    expect(fetchMock).toHaveBeenCalledWith('/api/openapi.json', expect.anything());

    vi.unstubAllGlobals();
  });

  it('composes global (forRoot), feature (forFeature), and service-level (.use) middlewares & auth helpers', async () => {
    const USERS_HTTP = new InjectionToken<ScopedHttpClient<'/users'>>('USERS_HTTP');
    const CHAT_WS = new InjectionToken<ScopedWebSocketClient<'chat:'>>('CHAT_WS');

    let createdSocket: MockSocket | null = null;
    const MockCtor = class extends MockSocket {
      constructor(url: string) {
        super(url);
        createdSocket = this;
      }
    };

    @Module({
      imports: [
        HttpModule.forFeature({
          path: '/users',
          token: USERS_HTTP,
          middlewares: [apiKeyAuth('feature-key')],
        }),
        WebSocketModule.forFeature({
          channel: 'chat:',
          token: CHAT_WS,
          middlewares: [wsApiKeyAuth('ws-feature-key')],
        }),
      ],
    })
    class UsersFeatureModule {}

    @Module({
      imports: [
        HttpModule.forRoot({
          baseUrl: '/api',
          middlewares: pipeMiddlewares(bearerAuth(() => 'global-jwt')),
        }),
        WebSocketModule.forRoot({
          url: 'wss://example.test/ws',
          autoConnect: true,
          middlewares: [wsBearerAuth(() => 'ws-jwt')],
          WebSocketImpl: MockCtor as unknown as new (url: string) => WebSocketLike,
        }),
        UsersFeatureModule,
      ],
    })
    class AppModule {}

    registerModule(AppModule);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const usersApi = Injector.resolve(USERS_HTTP).use(cfg => ({
      ...cfg,
      headers: { ...cfg.headers, 'X-Service': 'users-svc' },
    }));

    await usersApi.get('/99');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/users/99',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer global-jwt',
          'X-API-Key': 'feature-key',
          'X-Service': 'users-svc',
        }),
      })
    );

    const chatWs = Injector.resolve(CHAT_WS);
    createdSocket!.emit('open');
    chatWs.send('message', { text: 'hello' });
    expect(createdSocket!.sent).toContain(
      JSON.stringify({
        type: 'chat:message',
        payload: { text: 'hello', token: 'ws-jwt', apiKey: 'ws-feature-key' },
      })
    );

    vi.unstubAllGlobals();
  });
});
