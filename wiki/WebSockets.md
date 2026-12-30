# WebSockets (`@leroidespoissons/yaffa/ws`)

Yaffa ships an injectable `WebSocketClient` with reactive connection status, exponential-backoff reconnect, outbound message queueing, and automatic component cleanup.

```ts
import { Component, OnMount } from '@leroidespoissons/yaffa/core';
import { WebSocketClient } from '@leroidespoissons/yaffa/ws';

@Component({ selector: 'app-chat', templateUrl: './chat.component.html' })
export class ChatComponent implements OnMount {
  messages: string[] = [];
  constructor(private ws: WebSocketClient) {}

  onMount() {
    this.ws.connect('wss://api.example.com/ws');
    this.ws.bindComponent(this, 'chat:message', (msg: { text: string }) => {
      this.messages = [...this.messages, msg.text];
    });
  }

  sendMessage(text: string) {
    this.ws.send('chat:send', { text });
  }
}
```


## Root Module Configuration (`WebSocketModule.forRoot`) & Channel Scoping

Configure your WebSocket connection and optional OpenAPI `x-yaffa-ws` schema once in your root `@Module`, then scope services to a channel prefix:

```ts
import { Module, Injectable } from '@leroidespoissons/yaffa/core';
import { WebSocketClient, WebSocketModule } from '@leroidespoissons/yaffa/ws';
import apiSchema from './openapi.json';

@Module({
  imports: [
    WebSocketModule.forRoot({
      url: 'wss://api.example.com/ws',
      schema: apiSchema,
      schemaMode: 'strict',
      autoConnect: true,
    }),
  ],
})
export class AppModule {}

@Injectable()
export class ChatService {
  private readonly chatWs;

  constructor(ws: WebSocketClient) {
    // Only events under 'chat:' are suggested/allowed by TypeScript
    this.chatWs = ws.scope('chat:');
  }

  sendMessage(text: string) {
    this.chatWs.send('message', { text }); // -> emits 'chat:message'
  }
}
```


## RPC (`request()`), Handshake Auth, Rooms & DevTools Logging

- **RPC Request/Response**: `const res = await ws.request('math:add', { a: 2, b: 3 }, { timeoutMs: 5000 })` attaches a correlation `id` and resolves when the server replies with the matching `id`.
- **Handshake Auth**: Pass `handshakeAuth: () => ({ event: 'auth', payload: { token } })` to `connect()` or `WebSocketModule.forRoot()` to send an auth frame automatically on every `open` and reconnect.
- **Rooms / Auto-Resubscribe**: `ws.join('room:42')` / `ws.leave('room:42')` remembers active rooms and automatically re-joins them after a reconnect.
- **Feature Modules & Middlewares**: Use `WebSocketModule.forFeature({ channel: 'chat:', token: CHAT_WS, middlewares: [wsBearerAuth(...), wsApiKeyAuth(...)] })` or `ws.scope('chat:').use(...)`.
- **DevTools**: Outbound `SEND`/`RPC` and inbound `RECV` frames are automatically logged in the DevTools **Requests** tab and timeline.


### Feature-Level Configuration (`WebSocketModule.forFeature`)

Feature modules can register a channel-scoped `ScopedWebSocketClient` with extra feature-level middlewares (inheriting any global middlewares from `WebSocketModule.forRoot()`):

```ts
import { Module, Injectable, InjectionToken, Inject } from '@leroidespoissons/yaffa/core';
import { WebSocketModule, ScopedWebSocketClient, wsApiKeyAuth } from '@leroidespoissons/yaffa/ws';

export const CHAT_WS = new InjectionToken<ScopedWebSocketClient<'chat:'>>('CHAT_WS');

@Module({
  imports: [
    WebSocketModule.forFeature({
      channel: 'chat:',
      token: CHAT_WS,
      middlewares: [wsApiKeyAuth('chat-feature-key')],
    }),
  ],
})
export class ChatModule {}

@Injectable()
export class ChatService {
  constructor(@Inject(CHAT_WS) private readonly ws: ScopedWebSocketClient<'chat:'>) {}

  sendMessage(text: string) {
    this.ws.send('message', { text }); // -> emits 'chat:message' with root + feature middlewares
  }
}
```


### Offline Queue Cap (`maxQueueSize`)

Pass `maxQueueSize` (defaults to `100`) to `WebSocketModule.forRoot()` or `ws.connect()` to bound the outbound queue while disconnected (oldest frames are dropped once the cap is reached).


### Signal-Backed Streams (`toSignal()`)

Bridge any WebSocket event (or any subscribable/Observable) directly into a reactive `Ref` signal with automatic component unmount cleanup:

```ts
messages = this.chatWs.toSignal(this, 'message', {
  initialValue: [] as ChatMessage[],
  accumulate: (all, msg) => [...all, msg],
});
```

Then render `{{ messages().length }}` or `<li *for="msg of messages()">{{ msg.text }}</li>` directly in your template.


### Binding Directly to a Store with Batching (`bindStore()`)

Bridge inbound WebSocket events directly into a `Store` with optional time-window batching (`batchMs`) so high-frequency streams (e.g. busy chat rooms) don't flood the store or re-render components on every frame:

```ts
const AddMessagesBatch = createAction<ChatMessage[]>('chat/addBatch');

chatWs.bindStore(
  this,
  { message: AddMessagesBatch },
  {
    batchMs: 50,        // buffer for 50ms
    maxBatchSize: 100,  // flush early if 100 messages arrive
    batchMode: 'array', // 'array' passes ChatMessage[] in 1 dispatch; 'single' (default) dispatches each inside one batch() tick
  }
);
```
