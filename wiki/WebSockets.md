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
