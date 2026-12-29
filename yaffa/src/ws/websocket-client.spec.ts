import { describe, it, expect, vi } from 'vitest';
import { WebSocketClient } from './websocket-client';
import type { WebSocketLike } from './types';

class MockWebSocket implements WebSocketLike {
  public static instances: MockWebSocket[] = [];
  public readyState = 0;
  public sent: string[] = [];
  private listeners = new Map<string, Set<(e: any) => void>>();

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  public send(data: string) {
    this.sent.push(data);
  }

  public close() {
    this.readyState = 3;
    this.emit('close', {});
  }

  public addEventListener(type: string, fn: (e: any) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  public removeEventListener(type: string, fn: (e: any) => void) {
    this.listeners.get(type)?.delete(fn);
  }

  public emit(type: string, event: any) {
    if (type === 'open') this.readyState = 1;
    this.listeners.get(type)?.forEach(fn => fn(event));
  }
}

describe('WebSocketClient (@leroidespoissons/yaffa/ws)', () => {
  it('queues outbound messages while connecting, dispatches typed inbound events, and auto-cleans component bindings', () => {
    MockWebSocket.instances = [];
    const client = new WebSocketClient();
    client.connect('wss://example.test/ws', { WebSocketImpl: MockWebSocket, reconnect: false });

    expect(client.status()).toBe('connecting');
    client.send('chat:send', { text: 'hello' });

    const ws = MockWebSocket.instances[0];
    expect(ws.sent).toEqual([]);

    ws.emit('open', {});
    expect(client.status()).toBe('open');
    expect(ws.sent).toEqual([JSON.stringify({ type: 'chat:send', payload: { text: 'hello' } })]);

    const cleanups: Array<() => void> = [];
    const fakeComp = {
      __registerCleanup: (fn: () => void) => cleanups.push(fn),
      __triggerUpdate: vi.fn()
    };

    const received: unknown[] = [];
    client.bindComponent(fakeComp, 'chat:message', payload => received.push(payload));

    ws.emit('message', { data: JSON.stringify({ type: 'chat:message', payload: { from: 'bot' } }) });
    expect(received).toEqual([{ from: 'bot' }]);
    expect(fakeComp.__triggerUpdate).toHaveBeenCalledTimes(1);

    // Unmount cleanup unsubscribes
    cleanups.forEach(fn => fn());
    ws.emit('message', { data: JSON.stringify({ type: 'chat:message', payload: { from: 'bot2' } }) });
    expect(received).toHaveLength(1);

    client.disconnect();
    expect(client.status()).toBe('closed');
  });
});
