import type { WebSocketConstructorLike, WebSocketLike, WsEnvelope } from '../ws';

class MockTestSocket implements WebSocketLike {
  public readyState = 0;
  private listeners = new Map<string, Set<(ev: unknown) => void>>();

  constructor(
    public readonly url: string,
    private readonly onSend: (raw: string) => void
  ) {}

  public send(data: string): void {
    this.onSend(data);
  }

  public close(): void {
    this.readyState = 3;
    this.emit('close', {});
  }

  public addEventListener(type: string, listener: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  public removeEventListener(type: string, listener: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  public emit(type: string, ev: unknown = {}): void {
    if (type === 'open') this.readyState = 1;
    if (type === 'close') this.readyState = 3;
    this.listeners.get(type)?.forEach(fn => fn(ev));
  }
}

/**
 * Mock WebSocket controller for testing `WebSocketClient` and components without a live server.
 */
export class WsTestingController {
  public readonly sentRaw: string[] = [];
  public readonly sockets: MockTestSocket[] = [];

  /** Pass this as `WebSocketImpl` to `WebSocketClient.connect()` or `WebSocketModule.forRoot()`. */
  public readonly WebSocketImpl: WebSocketConstructorLike;

  constructor() {
    const self = this;
    this.WebSocketImpl = class extends MockTestSocket {
      constructor(url: string) {
        super(url, raw => self.sentRaw.push(raw));
        self.sockets.push(this);
      }
    };
  }

  /** Returns the most recently created mock socket. */
  public get currentSocket(): MockTestSocket {
    const sock = this.sockets[this.sockets.length - 1];
    if (!sock) throw new Error('[yaffa/testing] No WebSocket connection has been opened yet.');
    return sock;
  }

  /** Simulates the server accepting the connection (`open` event). */
  public open(): void {
    this.currentSocket.emit('open');
  }

  /** Simulates the server closing the connection (`close` event). */
  public close(): void {
    this.currentSocket.emit('close');
  }

  /** Simulates an inbound JSON envelope from the server. */
  public emitServer(type: string, payload: unknown, id?: string): void {
    const envelope: WsEnvelope = id !== undefined ? { type, payload, id } : { type, payload };
    this.currentSocket.emit('message', { data: JSON.stringify(envelope) });
  }

  /** Returns all parsed outbound JSON envelopes sent so far (optionally filtered by `type`). */
  public getSent(type?: string): WsEnvelope[] {
    const parsed = this.sentRaw
      .map(raw => {
        try {
          return JSON.parse(raw) as WsEnvelope;
        } catch {
          return null;
        }
      })
      .filter((e): e is WsEnvelope => e !== null);
    return type ? parsed.filter(e => e.type === type) : parsed;
  }

  /** Asserts that at least one outbound message of `type` was sent and returns the latest one. */
  public expectSent(type: string): WsEnvelope {
    const matches = this.getSent(type);
    if (matches.length === 0) {
      throw new Error(`[yaffa/testing] Expected outbound WebSocket message of type "${type}", found none.`);
    }
    return matches[matches.length - 1];
  }
}
