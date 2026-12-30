import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpClient } from '../http-client';
import { WebSocketClient } from '../../ws/websocket-client';
import {
  ApiSchemaValidationError,
  createWsSchemaValidator,
  generateApiTypesFromOpenApi,
  OpenApiDocument
} from './openapi-schema';

const SAMPLE_OPENAPI: OpenApiDocument = {
  openapi: '3.0.3',
  paths: {
    '/tasks': {
      post: {
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: { title: { type: 'string' }, done: { type: 'boolean' } }
              }
            }
          }
        },
        responses: {
          '201': {
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Task' }
              }
            }
          }
        }
      }
    }
  },
  components: {
    schemas: {
      Task: {
        type: 'object',
        required: ['id', 'title'],
        properties: { id: { type: 'number' }, title: { type: 'string' } }
      }
    }
  },
  'x-yaffa-ws': {
    'task:created': {
      send: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
      receive: { $ref: '#/components/schemas/Task' }
    }
  }
};

describe('OpenAPI 3.x schema codegen & runtime validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates YaffaApiRegistry and YaffaWsRegistry TypeScript declarations without TS2411/TS2413 index collisions', () => {
    const dts = generateApiTypesFromOpenApi({
      ...SAMPLE_OPENAPI,
      paths: {
        ...SAMPLE_OPENAPI.paths,
        '/tasks/{id}': {
          get: { responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Task' } } } } } }
        },
        '/tasks/stats': {
          get: { responses: { '200': { content: { 'application/json': { schema: { type: 'object', properties: { count: { type: 'number' } } } } } } } }
        },
        '/tasks/{id}/comments': {
          get: { responses: { '200': { content: { 'application/json': { schema: { type: 'array', items: { type: 'string' } } } } } } }
        }
      }
    });
    expect(dts).toContain('interface YaffaApiRegistry');
    expect(dts).toContain('"POST /tasks"');
    expect(dts).toContain('"GET /tasks/{id}"');
    expect(dts).toContain('"GET /tasks/stats"');
    expect(dts).toContain('"GET /tasks/{id}/comments"');
    expect(dts).not.toContain('[key: `GET /tasks/${string}`]');
    expect(dts).toContain('interface YaffaWsRegistry');
    expect(dts).toContain('"task:created"');
  });

  it('validates HttpClient requests and responses in strict, warn, and off modes', async () => {
    const client = new HttpClient();
    client.useSchema(SAMPLE_OPENAPI); // defaults to 'strict'

    // Invalid request body throws ApiSchemaValidationError before fetch
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(client.post('/tasks', { done: true })).rejects.toBeInstanceOf(ApiSchemaValidationError);
    expect(fetchMock).not.toHaveBeenCalled();

    // Invalid response throws ApiSchemaValidationError in strict mode
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'not-a-number' }), {
        status: 201,
        headers: { 'content-type': 'application/json' }
      })
    );
    await expect(client.post('/tasks', { title: 'Ship 3.0' })).rejects.toBeInstanceOf(ApiSchemaValidationError);

    // Warn mode logs warning and returns data
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    client.useSchema(SAMPLE_OPENAPI, { mode: 'warn' });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'bad' }), {
        status: 201,
        headers: { 'content-type': 'application/json' }
      })
    );
    const res = await client.post('/tasks', { title: 'Ship 3.0' });
    expect(res).toEqual({ id: 'bad' });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();

    // Off mode skips validation completely
    client.useSchema(SAMPLE_OPENAPI, { mode: 'off' });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ anything: true }), {
        status: 201,
        headers: { 'content-type': 'application/json' }
      })
    );
    expect(await client.post('/tasks', { invalid: 1 })).toEqual({ anything: true });
  });

  it('validates WebSocketClient send payloads against x-yaffa-ws in strict mode', () => {
    const ws = new WebSocketClient();
    ws.setSchemaValidator(createWsSchemaValidator(SAMPLE_OPENAPI, 'strict'));
    expect(() => ws.send('task:created', { title: 123 as unknown as string })).toThrow(ApiSchemaValidationError);
    expect(() => ws.send('task:created', { title: 'Valid' })).not.toThrow();
  });
});
