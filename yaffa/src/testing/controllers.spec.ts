import { describe, it, expect, afterEach } from 'vitest';
import { clearDevToolsHistory, getDevToolsRequests } from '../core/devtools/history';
import { HttpClient, isJwtExpired, jwtAuth, refreshAuthInterceptor, xsrfMiddleware } from '../http';
import { createAction, Store } from '../store';
import { WebSocketClient } from '../ws';
import { HttpTestingController } from './http-testing-controller';
import { WsTestingController } from './ws-testing-controller';

describe('HttpTestingController, WsTestingController, XSRF, 401 refresh, WS RPC & rooms', () => {
  const httpCtrl = new HttpTestingController();

  afterEach(() => {
    httpCtrl.restore();
    clearDevToolsHistory();
  });

  it('supports HttpTestingController, xsrfMiddleware, refreshAuthInterceptor, and progress callbacks', async () => {
    httpCtrl.install();
    document.cookie = 'XSRF-TOKEN=secret-csrf-123';

    let refreshCount = 0;
    const http = new HttpClient();
    http.addRequestInterceptor(xsrfMiddleware());
    http.addResponseInterceptor(
      refreshAuthInterceptor({
        refreshToken: async () => {
          refreshCount++;
          return 'fresh-token';
        },
      })
    );

    const uploadEvents: number[] = [];
    const postPromise = http.post<{ ok: boolean }>(
      '/api/items',
      { name: 'Book' },
      { onUploadProgress: e => uploadEvents.push(e.percent) }
    );

    // Wait a microtask for async request interceptor to enqueue fetch
    await Promise.resolve();
    const req1 = httpCtrl.expectOne('/api/items');
    expect(req1.headers['X-XSRF-TOKEN']).toBe('secret-csrf-123');
    req1.error(401, { error: 'expired' });

    // Wait for refreshAuthInterceptor to replay the request
    await new Promise(r => setTimeout(r, 10));
    const replayed = httpCtrl.expectOne('/api/items');
    expect(replayed.headers['Authorization']).toBe('Bearer fresh-token');
    replayed.flush({ ok: true });

    const result = await postPromise;
    expect(result).toEqual({ ok: true });
    expect(refreshCount).toBe(1);
    expect(uploadEvents).toContain(100);
    httpCtrl.verify();
  });

  it('supports WsTestingController, handshakeAuth, RPC request(), room auto-resubscribe, and DevTools logging', async () => {
    const wsCtrl = new WsTestingController();
    const ws = new WebSocketClient();

    ws.connect('wss://test.local/ws', {
      WebSocketImpl: wsCtrl.WebSocketImpl,
      reconnectDelayMs: 10,
      handshakeAuth: () => ({ event: 'auth:init', payload: { token: 'jwt-1' } }),
    });

    wsCtrl.open();
    // Handshake auth frame sent automatically on open
    expect(wsCtrl.expectSent('auth:init').payload).toEqual({ token: 'jwt-1' });

    // Join room & verify room:join sent
    ws.join('room:42');
    expect(wsCtrl.expectSent('room:join').payload).toEqual({ room: 'room:42' });

    // RPC request/response with correlation id
    const rpcPromise = ws.request<{ sum: number }>('math:add', { a: 2, b: 3 });
    const rpcSent = wsCtrl.expectSent('math:add');
    expect(rpcSent.id).toBeTruthy();

    wsCtrl.emitServer('math:add', { sum: 5 }, rpcSent.id);
    expect(await rpcPromise).toEqual({ sum: 5 });

    // DevTools logged WS frames
    const wsLogs = getDevToolsRequests().filter(r => r.kind === 'ws');
    expect(wsLogs.length).toBeGreaterThanOrEqual(2);

    // Simulate disconnect -> reconnect -> auto-resubscribe room:42
    wsCtrl.close();
    await new Promise(r => setTimeout(r, 30));
    wsCtrl.open();
    expect(wsCtrl.getSent('room:join').length).toBe(2);

    ws.disconnect();
  });

  it('proactively refreshes expired JWTs with jwtAuth strategy', async () => {
    httpCtrl.install();
    const expiredPayload = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 60 }));
    const expiredJwt = `eyJhbGciOiJIUzI1NiJ9.${expiredPayload}.sig`;
    expect(isJwtExpired(expiredJwt)).toBe(true);

    const http = new HttpClient();
    http.addRequestInterceptor(
      jwtAuth({
        getToken: () => expiredJwt,
        refreshToken: async () => 'refreshed-jwt-token',
      })
    );

    const p = http.get<{ ok: boolean }>('/api/me');
    await new Promise(r => setTimeout(r, 10));
    const req = httpCtrl.expectOne('/api/me');
    expect(req.headers['Authorization']).toBe('Bearer refreshed-jwt-token');
    req.flush({ ok: true });
    expect(await p).toEqual({ ok: true });
    httpCtrl.verify();
  });

  it('bridges WebSocket streams into reactive signals with toSignal() and auto-cleans up on unmount', () => {
    const wsCtrl = new WsTestingController();
    const ws = new WebSocketClient();
    ws.connect('wss://test.local/ws', { WebSocketImpl: wsCtrl.WebSocketImpl });
    wsCtrl.open();

    const cleanups: Array<() => void> = [];
    const fakeComp = { __registerCleanup: (fn: () => void) => cleanups.push(fn) };

    const chatWs = ws.scope('chat:');
    const messages = chatWs.toSignal(fakeComp, 'message', {
      initialValue: [] as string[],
      accumulate: (all, msg: unknown) => [...all, String(msg)],
    });

    expect(messages()).toEqual([]);
    wsCtrl.emitServer('chat:message', 'hello');
    wsCtrl.emitServer('chat:message', 'world');
    expect(messages()).toEqual(['hello', 'world']);

    // Simulate component unmount -> unsubscribes automatically
    cleanups.forEach(fn => fn());
    wsCtrl.emitServer('chat:message', 'ignored');
    expect(messages()).toEqual(['hello', 'world']);

    ws.disconnect();
  });

  it('batches high-frequency WebSocket messages into Store via bindStore({ batchMs, batchMode })', async () => {
    const wsCtrl = new WsTestingController();
    const ws = new WebSocketClient();
    ws.connect('wss://test.local/ws', { WebSocketImpl: wsCtrl.WebSocketImpl });
    wsCtrl.open();

    const AddBatchAction = createAction<string[]>('chat/addBatch');
    type S = { messages: string[]; dispatches: number };
    const store = new Store<S, ReturnType<typeof AddBatchAction>>(
      (state, action) => {
        if (AddBatchAction.match(action)) {
          return {
            messages: [...state.messages, ...action.payload],
            dispatches: state.dispatches + 1,
          };
        }
        return state;
      },
      { messages: [], dispatches: 0 }
    );

    const chatWs = ws.scope('chat:');
    const unbind = chatWs.bindStore(
      store,
      { message: AddBatchAction },
      { batchMs: 25, batchMode: 'array', maxBatchSize: 50 }
    );

    // Burst 5 messages rapidly
    for (let i = 1; i <= 5; i++) {
      wsCtrl.emitServer('chat:message', `msg-${i}`);
    }
    // Not flushed yet
    expect(store.getState().dispatches).toBe(0);

    await new Promise(r => setTimeout(r, 40));
    expect(store.getState().dispatches).toBe(1);
    expect(store.getState().messages).toEqual(['msg-1', 'msg-2', 'msg-3', 'msg-4', 'msg-5']);

    unbind();
    ws.disconnect();
  });
});
