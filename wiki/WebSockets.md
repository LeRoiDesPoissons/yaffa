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
