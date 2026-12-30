# HTTP Client (`@leroidespoissons/yaffa/http`)

`HttpClient` is an `@Injectable()` fetch wrapper with typed methods, interceptors, exponential-backoff retries, request timeouts, and hierarchical `CacheKey` caching.

## Configuration & Interceptors

```typescript
import { Injectable } from '@leroidespoissons/yaffa/core';
import { HttpClient } from '@leroidespoissons/yaffa/http';

@Injectable()
export class TaskApiService {
  constructor(private http: HttpClient) {
    this.http.configure({
      baseUrl: '/api',
      headers: { 'X-Client': 'Yaffa' }
    });

    this.http.addRequestInterceptor(config => ({
      ...config,
      headers: { ...config.headers, Authorization: `Bearer ${getToken()}` }
    }));

    this.http.addResponseInterceptor(response => {
      if (response.status === 401) {
        // handle unauthorized
      }
      return response;
    });
  }
}
```

## Typed Requests, Caching & Retries

```typescript
const tasks = await this.http.get<Task[]>('/todos', {
  params: { _limit: 10, completed: false },
  cacheKey: ['tasks', 'list', filter],
  cacheTtlMs: 30_000,
  timeoutMs: 5_000,
  retry: { count: 2, delayMs: 250, backoffFactor: 2 }
});
```

- **Hierarchical Cache Invalidation**: Calling `invalidateCache(['tasks', 'list'])` clears every cached and in-flight key starting with `['tasks', 'list', ...]`, while keeping `['tasks', 'detail', id]` intact. In-flight requests that finish after invalidation never write stale data back into the cache.
- **Native Body Support**: `FormData`, `Blob`, `URLSearchParams`, `ArrayBuffer`, `ReadableStream`, and strings are sent as-is; plain objects are JSON-serialized with `Content-Type: application/json`.
- **JSON & Empty Responses**: Handles `application/json`, `+json` media types (e.g. `application/problem+json`), `204`/`205`, and empty JSON bodies cleanly.
- **Error Handling**: Non-2xx responses throw `HttpError` with `status`, `statusText`, `data`, and `url`.

```typescript
import { HttpError } from '@leroidespoissons/yaffa/http';

try {
  await this.http.post('/todos', { title: 'New Task' });
  this.http.invalidateCache(['tasks', 'list']);
} catch (err) {
  if (err instanceof HttpError) {
    console.error(err.status, err.data);
  }
}
```


## In-Flight GET Deduplication, Stale-While-Revalidate & Auto-Abort

- Concurrent `GET` requests to the same URL/key automatically share one in-flight `fetch()` promise.
- Pass `staleWhileRevalidate: true` to return expired cached data immediately while refreshing in the background.
- Use `this.useResource((signal) => http.get('/items', { signal }))` inside any component to automatically abort in-flight requests on unmount.


## OpenAPI 3.x Schema Codegen & Runtime Validation

Generate `src/yaffa-api.d.ts` from an OpenAPI 3.x JSON schema (including optional `x-yaffa-ws` WebSocket channels):

```bash
yaffa api:sync ./openapi.json
```

Enable runtime validation on `HttpClient` (defaults to `'strict'`, configurable `'strict' | 'warn' | 'off'`) and `WebSocketClient`:

```ts
import { HttpClient, createWsSchemaValidator } from '@leroidespoissons/yaffa/http';
import { WebSocketClient } from '@leroidespoissons/yaffa/ws';
import schema from './openapi.json';

http.useSchema(schema, { mode: 'strict' });
ws.setSchemaValidator(createWsSchemaValidator(schema, 'strict'));
```


## Root Module Configuration (`HttpModule.forRoot`) & Path Scoping

Configure `baseUrl`, default headers, and your OpenAPI 3.x schema once in your root `@Module`, then scope individual services to their target path:

```ts
import { Module, Injectable } from '@leroidespoissons/yaffa/core';
import { HttpClient, HttpModule } from '@leroidespoissons/yaffa/http';
import apiSchema from './openapi.json';

@Module({
  imports: [
    HttpModule.forRoot({
      baseUrl: '/api',
      headers: { 'X-Client': 'web' },
      schema: apiSchema,
      schemaMode: 'strict', // 'strict' | 'warn' | 'off'
    }),
  ],
})
export class AppModule {}

@Injectable()
export class UsersService {
  private readonly api;

  constructor(http: HttpClient) {
    // Only routes under '/users' are suggested/allowed by TypeScript when `yaffa api:sync` has been run
    this.api = http.scope('/users');
  }

  getById(id: string) {
    return this.api.get(`/${id}`); // -> GET /api/users/{id}
  }
}
```


## Middlewares, Auth Helpers, XSRF, 401 Refresh & Progress

```ts
import {
  HttpModule,
  pipeMiddlewares,
  bearerAuth,
  apiKeyAuth,
  xsrfMiddleware,
  refreshAuthInterceptor,
} from '@leroidespoissons/yaffa/http';

HttpModule.forRoot({
  baseUrl: '/api',
  schemaUrl: '/api/openapi.json', // mutually exclusive with `schema`
  middlewares: pipeMiddlewares(
    bearerAuth(() => auth.getToken()),
    xsrfMiddleware() // reads XSRF-TOKEN cookie -> X-XSRF-TOKEN header
  ),
  responseMiddlewares: [
    refreshAuthInterceptor({
      refreshToken: () => auth.refreshAccessToken(),
    }),
  ],
});
```

Feature modules can register a pre-scoped client with extra middlewares via `HttpModule.forFeature({ path: '/users', token: USERS_HTTP, middlewares: [apiKeyAuth('key')] })`, and individual requests support `onUploadProgress` and `onDownloadProgress` callbacks.


## Auth Strategies (`jwtAuth`, `oauth2Auth`, `cookieSessionAuth`)

Yaffa provides ready-to-use auth strategies in `@leroidespoissons/yaffa/http`:

- **`jwtAuth({ getToken, storageKey, refreshToken, skewSeconds })`** — Reads a JWT, checks `isJwtExpired(token, skewSeconds)` before sending, proactively refreshes (deduplicated) if expired, and attaches `Authorization: Bearer <token>`.
- **`oauth2Auth({ getAccessToken, refreshAccessToken, onAuthFailure })`** — Returns `{ requestMiddleware, responseMiddleware }` combining Bearer attachment with deduplicated `401` refresh-and-replay.
- **`cookieSessionAuth({ cookieName, headerName })`** — Cookie-based session XSRF protection (`XSRF-TOKEN` → `X-XSRF-TOKEN`).
- **`bearerAuth`**, **`basicAuth`**, **`apiKeyAuth`**, **`decodeJwtPayload(token)`**, **`isJwtExpired(token, skewSeconds?)`**.

```ts
HttpModule.forRoot({
  baseUrl: '/api',
  middlewares: [
    jwtAuth({
      storageKey: 'access_token',
      skewSeconds: 30,
      refreshToken: () => Injector.resolve(AuthService).refresh(),
    }),
  ],
});
```


### Feature-Level Configuration (`HttpModule.forFeature`)

Feature modules can register a pre-scoped `ScopedHttpClient` targeting a specific path prefix with feature-specific middlewares:

```ts
import { Module, Injectable, InjectionToken, Injector } from '@leroidespoissons/yaffa/core';
import { HttpModule, ScopedHttpClient, apiKeyAuth } from '@leroidespoissons/yaffa/http';

export const USERS_HTTP = new InjectionToken<ScopedHttpClient<'/users'>>('USERS_HTTP');

@Module({
  imports: [
    HttpModule.forFeature({
      path: '/users',
      token: USERS_HTTP,
      middlewares: [apiKeyAuth('users-feature-key')],
    }),
  ],
})
export class UsersModule {}

@Injectable()
export class UsersService {
  private readonly api = Injector.resolve(USERS_HTTP);

  getById(id: string) {
    return this.api.get(`/${id}`); // -> GET /api/users/{id} with root + feature middlewares
  }
}
```

> [!TIP]
> You can also inject `USERS_HTTP` via a factory provider: `{ provide: UsersService, deps: [USERS_HTTP], useFactory: (api) => new UsersService(api) }`.


## Default Credentials & Server-Sent Events (`http.stream()`)

- **Default Credentials**: Set `credentials: 'include'` once in `HttpModule.forRoot({ baseUrl: '/api', credentials: 'include' })` (or `http.configure({ credentials: 'include' })`) so cookie-session requests automatically include cookies.
- **Server-Sent Events (SSE)**: Stream one-way server updates with `http.stream(url, { onMessage, parseJson, eventName, withCredentials })`:

```ts
const sub = http.stream<{ text: string }>('/events/notifications', {
  parseJson: true,
  onMessage: data => console.log('Notification:', data.text),
});

// Later, when done:
sub.close();
```
