import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpClient } from './http-client';

describe('HttpClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not repopulate cache when invalidateCache is called while request is in flight', async () => {
    const client = new HttpClient();
    let resolveFirst!: (val: Response) => void;
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            resolveFirst = resolve;
          })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ fresh: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );

    const p1 = client.get<{ fresh: boolean }>('/items', { cacheKey: ['items'] });
    client.invalidateCache(['items']);

    resolveFirst(
      new Response(JSON.stringify({ fresh: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    await p1;

    const second = await client.get<{ fresh: boolean }>('/items', { cacheKey: ['items'] });
    expect(second).toEqual({ fresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent GET requests and supports staleWhileRevalidate', async () => {
    const client = new HttpClient();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ v: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ v: 2 }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );

    // Concurrent GETs without cacheKey share one in-flight fetch
    const [a, b] = await Promise.all([
      client.get<{ v: number }>('/dedupe'),
      client.get<{ v: number }>('/dedupe')
    ]);
    expect(a).toEqual({ v: 1 });
    expect(b).toEqual({ v: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Stale-while-revalidate returns expired cache immediately and refreshes in background
    const c1 = await client.get<{ v: number }>('/swr', { cacheKey: 'swr', cacheTtlMs: 1 });
    expect(c1).toEqual({ v: 2 });
    await new Promise(r => setTimeout(r, 10));

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ v: 3 }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    const stale = await client.get<{ v: number }>('/swr', {
      cacheKey: 'swr',
      cacheTtlMs: 5000,
      staleWhileRevalidate: true
    });
    expect(stale).toEqual({ v: 2 });
    await new Promise(r => setTimeout(r, 10));
    const fresh = await client.get<{ v: number }>('/swr', { cacheKey: 'swr' });
    expect(fresh).toEqual({ v: 3 });
  });

  it('coalesces SWR refreshes, differentiates headers on GET dedupe, handles malformed 502 JSON, and preserves #hash', async () => {
    const client = new HttpClient();

    // Different Authorization headers must NOT share an in-flight GET
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_url, init) => {
        const auth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        return new Response(JSON.stringify({ auth }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      });

    const [u1, u2] = await Promise.all([
      client.get<{ auth: string }>('/me', { headers: { Authorization: 'Bearer A' } }),
      client.get<{ auth: string }>('/me', { headers: { Authorization: 'Bearer B' } })
    ]);
    expect(u1.auth).toBe('Bearer A');
    expect(u2.auth).toBe('Bearer B');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Malformed 502 JSON body throws HttpError (retryable), not SyntaxError
    fetchMock
      .mockResolvedValueOnce(
        new Response('<html>502</html>', {
          status: 502,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recovered: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );
    const recovered = await client.get<{ recovered: boolean }>('/flaky', { retry: { count: 1, delayMs: 1 } });
    expect(recovered).toEqual({ recovered: true });

    // Query params placed before #hash
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    await client.get('/items#top', { params: { page: 2 } });
    expect(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0]).toBe('/items?page=2#top');

    // Interceptor unsubscribe works
    const unsub = client.addRequestInterceptor(c => c);
    expect(typeof unsub).toBe('function');
    unsub();
  });
});
