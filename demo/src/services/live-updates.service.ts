import { Injectable } from '@leroidespoissons/yaffa/core';
import { WebSocketClient } from '@leroidespoissons/yaffa/ws';
import type { ActivityEvent } from '../shared/models';

@Injectable()
export class LiveUpdatesService {
  readonly channel = this.ws.scope('tasks:');
  readonly status = this.ws.status;

  constructor(private ws: WebSocketClient) {}

  joinBoard() {
    this.ws.join('tasks');
  }

  leaveBoard() {
    this.ws.leave('tasks');
  }

  watchActivity(component: object) {
    return this.channel.toSignal< 'activity', ActivityEvent[]>(component, 'activity', {
      initialValue: [],
      accumulate: (all, ev) => [ev, ...all].slice(0, 12)
    });
  }

  ping(): Promise<{ pong: boolean; serverTime: string }> {
    return this.ws.request<{ pong: boolean; serverTime: string }, 'ping'>(
      'ping',
      { ts: Date.now() },
      { timeoutMs: 4000 }
    );
  }
}
