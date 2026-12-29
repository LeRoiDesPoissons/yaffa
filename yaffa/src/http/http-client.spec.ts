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
});
