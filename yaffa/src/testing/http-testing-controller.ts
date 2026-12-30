export interface TestHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
  /** Resolves the pending fetch with a JSON/text Response. */
  flush(body: unknown, init?: { status?: number; statusText?: string; headers?: Record<string, string> }): void;
  /** Resolves the pending fetch with an HTTP error status (e.g. 404 or 500). */
  error(status: number, body?: unknown, statusText?: string): void;
  /** Rejects the pending fetch with a network error (e.g. TypeError: Failed to fetch). */
  networkError(err?: unknown): void;
}

interface PendingFetch {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
  resolve: (res: Response) => void;
  reject: (err: unknown) => void;
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * Angular-style HTTP mock backend for testing `HttpClient` and services without manual `fetch` stubbing.
 */
export class HttpTestingController {
  private originalFetch: typeof fetch | undefined;
  private wasInstalled = false;
  private pending: PendingFetch[] = [];

  /** Installs the mock `fetch` interceptor on `globalThis`. */
  public install(): this {
    if (!this.wasInstalled) {
      this.originalFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined;
      this.wasInstalled = true;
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

      return new Promise<Response>((resolve, reject) => {
        const entry: PendingFetch = { url, method, headers, body: init?.body, resolve, reject };
        if (init?.signal) {
          const onAbort = () => {
            this.pending = this.pending.filter(p => p !== entry);
            const abortErr =
              typeof DOMException !== 'undefined'
                ? new DOMException('Aborted', 'AbortError')
                : Object.assign(new Error('Aborted'), { name: 'AbortError' });
            reject(abortErr);
          };
          if (init.signal.aborted) {
            onAbort();
            return;
          }
          init.signal.addEventListener('abort', onAbort, { once: true });
        }
        this.pending.push(entry);
      });
    }) as typeof fetch;
    return this;
  }

  /** Restores the original `globalThis.fetch` and clears pending requests. */
  public restore(): void {
    if (this.wasInstalled) {
      if (this.originalFetch) {
        globalThis.fetch = this.originalFetch;
      } else {
        delete (globalThis as unknown as { fetch?: unknown }).fetch;
      }
      this.originalFetch = undefined;
      this.wasInstalled = false;
    }
    this.pending = [];
  }

  private matches(
    req: PendingFetch,
    matcher: string | RegExp | ((r: { url: string; method: string }) => boolean)
  ): boolean {
    if (typeof matcher === 'string') return req.url === matcher;
    if (matcher instanceof RegExp) {
      if (matcher.global || matcher.sticky) matcher.lastIndex = 0;
      return matcher.test(req.url);
    }
    return matcher({ url: req.url, method: req.method });
  }

  /** Asserts that no pending request matches `matcher`. */
  public expectNone(
    matcher: string | RegExp | ((req: { url: string; method: string }) => boolean)
  ): void {
    const matches = this.pending.filter(p => this.matches(p, matcher));
    if (matches.length > 0) {
      throw new Error(
        `[yaffa/testing] Expected no matching HTTP requests for ${String(matcher)}, found ${matches.length}.`
      );
    }
  }

  /**
   * Expects exactly one pending request matching `matcher` (exact URL string, RegExp, or predicate)
   * and returns a {@link TestHttpRequest} handle to flush or error it.
   */
  public expectOne(
    matcher: string | RegExp | ((req: { url: string; method: string }) => boolean)
  ): TestHttpRequest {
    const matches = this.pending.filter(p => this.matches(p, matcher));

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
        const status = init.status ?? 200;
        const isNullBody = NULL_BODY_STATUSES.has(status);
        const isString = typeof body === 'string';
        const payload = isNullBody ? null : body === undefined ? '' : isString ? body : JSON.stringify(body);
        const headers: Record<string, string> = {
          ...(isString || isNullBody ? {} : { 'content-type': 'application/json' }),
          ...(init.headers ?? {}),
        };
        const res = new Response(payload, {
          status,
          statusText: init.statusText ?? 'OK',
          headers,
        });
        Object.defineProperty(res, 'url', { value: req.url });
        req.resolve(res);
      },
      error(status, body = { error: 'Error' }, statusText = 'Error') {
        const isNullBody = NULL_BODY_STATUSES.has(status);
        const payload = isNullBody ? null : typeof body === 'string' ? body : JSON.stringify(body);
        const res = new Response(payload, {
          status,
          statusText,
          headers: isNullBody ? {} : { 'content-type': 'application/json' },
        });
        Object.defineProperty(res, 'url', { value: req.url });
        req.resolve(res);
      },
      networkError(err = new TypeError('Failed to fetch')) {
        req.reject(err);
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
