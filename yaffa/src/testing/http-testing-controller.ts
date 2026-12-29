export interface TestHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
  /** Resolves the pending fetch with a JSON/text Response. */
  flush(body: unknown, init?: { status?: number; statusText?: string; headers?: Record<string, string> }): void;
  /** Resolves the pending fetch with an HTTP error status (e.g. 404 or 500). */
  error(status: number, body?: unknown, statusText?: string): void;
}

interface PendingFetch {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
  resolve: (res: Response) => void;
}

/**
 * Angular-style HTTP mock backend for testing `HttpClient` and services without manual `fetch` stubbing.
 */
export class HttpTestingController {
  private originalFetch: typeof fetch | undefined;
  private pending: PendingFetch[] = [];

  /** Installs the mock `fetch` interceptor on `globalThis`. */
  public install(): this {
    if (!this.originalFetch && typeof globalThis.fetch === 'function') {
      this.originalFetch = globalThis.fetch;
    }
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers: Record<string, string> = {};
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => {
            headers[k] = v;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) headers[k] = v;
        } else {
          Object.assign(headers, init.headers);
        }
      }

      return new Promise<Response>(resolve => {
        this.pending.push({ url, method, headers, body: init?.body, resolve });
      });
    }) as typeof fetch;
    return this;
  }

  /** Restores the original `globalThis.fetch` and clears pending requests. */
  public restore(): void {
    if (this.originalFetch) {
      globalThis.fetch = this.originalFetch;
      this.originalFetch = undefined;
    }
    this.pending = [];
  }

  /**
   * Expects exactly one pending request matching `matcher` (exact URL string, RegExp, or predicate)
   * and returns a {@link TestHttpRequest} handle to flush or error it.
   */
  public expectOne(
    matcher: string | RegExp | ((req: { url: string; method: string }) => boolean)
  ): TestHttpRequest {
    const matches = this.pending.filter(p => {
      if (typeof matcher === 'string') return p.url === matcher;
      if (matcher instanceof RegExp) return matcher.test(p.url);
      return matcher({ url: p.url, method: p.method });
    });

    if (matches.length !== 1) {
      throw new Error(
        `[yaffa/testing] Expected 1 matching HTTP request for ${String(matcher)}, found ${matches.length}.`
      );
    }

    const req = matches[0];
    this.pending = this.pending.filter(p => p !== req);

    return {
      url: req.url,
      method: req.method,
      headers: req.headers,
      body: req.body,
      flush(body, init = {}) {
        const isString = typeof body === 'string';
        const payload = body === undefined ? '' : isString ? body : JSON.stringify(body);
        const headers: Record<string, string> = {
          ...(isString ? {} : { 'content-type': 'application/json' }),
          ...(init.headers ?? {}),
        };
        const res = new Response(payload, {
          status: init.status ?? 200,
          statusText: init.statusText ?? 'OK',
          headers,
        });
        Object.defineProperty(res, 'url', { value: req.url });
        req.resolve(res);
      },
      error(status, body = { error: 'Error' }, statusText = 'Error') {
        const payload = typeof body === 'string' ? body : JSON.stringify(body);
        const res = new Response(payload, {
          status,
          statusText,
          headers: { 'content-type': 'application/json' },
        });
        Object.defineProperty(res, 'url', { value: req.url });
        req.resolve(res);
      },
    };
  }

  /** Asserts that no unmatched HTTP requests remain open. */
  public verify(): void {
    if (this.pending.length > 0) {
      const urls = this.pending.map(p => `${p.method} ${p.url}`).join(', ');
      throw new Error(`[yaffa/testing] Expected no open HTTP requests, found ${this.pending.length}: ${urls}`);
    }
  }
}
