export type ApiSchemaValidationMode = 'strict' | 'warn' | 'off';

export interface JsonSchema {
  $ref?: string;
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'null';
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: Array<string | number | boolean | null>;
  nullable?: boolean;
}

export interface OpenApiOperation {
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: JsonSchema }>;
  };
  responses?: Record<string, { content?: Record<string, { schema?: JsonSchema }> }>;
}

export interface OpenApiDocument {
  openapi: string;
  info?: { title?: string; version?: string };
  paths: Record<string, Partial<Record<'get' | 'post' | 'put' | 'patch' | 'delete', OpenApiOperation>>>;
  components?: {
    schemas?: Record<string, JsonSchema>;
  };
  'x-yaffa-ws'?: Record<string, { send?: JsonSchema; receive?: JsonSchema }>;
}

export class ApiSchemaValidationError extends Error {
  constructor(
    public readonly phase: 'request' | 'response' | 'ws-send' | 'ws-receive',
    public readonly target: string,
    public readonly issues: string[]
  ) {
    super(`[yaffa/api-schema] ${phase} validation failed for ${target}: ${issues.join('; ')}`);
    this.name = 'ApiSchemaValidationError';
  }
}

export function resolveSchemaRef(
  schema: JsonSchema,
  doc: OpenApiDocument,
  visited = new Set<string>()
): JsonSchema {
  if (!schema.$ref) return schema;
  if (visited.has(schema.$ref)) return schema;
  const prefix = '#/components/schemas/';
  if (schema.$ref.startsWith(prefix)) {
    const name = schema.$ref.slice(prefix.length);
    const schemas = doc.components?.schemas;
    if (schemas && Object.prototype.hasOwnProperty.call(schemas, name)) {
      const nextVisited = new Set(visited);
      nextVisited.add(schema.$ref);
      return resolveSchemaRef(schemas[name], doc, nextVisited);
    }
  }
  return schema;
}

/**
 * Validates a runtime value against a JSON Schema (from an OpenAPI 3.x document).
 * Returns an array of human-readable validation error strings (empty when valid).
 */
export function validateAgainstJsonSchema(
  value: unknown,
  rawSchema: JsonSchema,
  doc: OpenApiDocument,
  fieldPath = '$',
  visited = new Set<string>()
): string[] {
  if (rawSchema.$ref) {
    if (visited.has(rawSchema.$ref)) return [];
    visited = new Set(visited).add(rawSchema.$ref);
  }
  const schema = resolveSchemaRef(rawSchema, doc);
  const issues: string[] = [];

  if (value === null) {
    if (schema.nullable || schema.type === 'null') return [];
    return [`${fieldPath}: expected ${schema.type ?? 'value'}, received null`];
  }

  if (schema.enum && !schema.enum.includes(value as string | number | boolean | null)) {
    issues.push(`${fieldPath}: expected one of [${schema.enum.join(', ')}], received ${JSON.stringify(value)}`);
    return issues;
  }

  if (schema.type === 'string' && typeof value !== 'string') {
    issues.push(`${fieldPath}: expected string, received ${typeof value}`);
  } else if (schema.type === 'number' && (typeof value !== 'number' || Number.isNaN(value))) {
    issues.push(`${fieldPath}: expected number, received ${typeof value}`);
  } else if (schema.type === 'integer' && (typeof value !== 'number' || !Number.isInteger(value))) {
    issues.push(`${fieldPath}: expected integer, received ${JSON.stringify(value)}`);
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') {
    issues.push(`${fieldPath}: expected boolean, received ${typeof value}`);
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      issues.push(`${fieldPath}: expected array, received ${typeof value}`);
    } else if (schema.items) {
      value.forEach((item, idx) => {
        issues.push(...validateAgainstJsonSchema(item, schema.items!, doc, `${fieldPath}[${idx}]`, visited));
      });
    }
  } else if (schema.type === 'object' || schema.properties) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      issues.push(`${fieldPath}: expected object, received ${Array.isArray(value) ? 'array' : typeof value}`);
    } else {
      const rec = value as Record<string, unknown>;
      for (const reqKey of schema.required ?? []) {
        if (!Object.prototype.hasOwnProperty.call(rec, reqKey) || rec[reqKey] === undefined) {
          issues.push(`${fieldPath}.${reqKey}: missing required property`);
        }
      }
      if (schema.properties) {
        for (const [k, propSchema] of Object.entries(schema.properties)) {
          if (Object.prototype.hasOwnProperty.call(rec, k) && rec[k] !== undefined) {
            issues.push(...validateAgainstJsonSchema(rec[k], propSchema, doc, `${fieldPath}.${k}`, visited));
          }
        }
      }
    }
  }

  return issues;
}

const compiledPathCache = new WeakMap<object, Array<{ pattern: string; regex: RegExp; item: OpenApiDocument['paths'][string] }>>();

export function matchOpenApiPath(
  requestUrl: string,
  paths: OpenApiDocument['paths']
): { pattern: string; item: OpenApiDocument['paths'][string] } | null {
  if (!paths || typeof paths !== 'object') return null;
  const cleanPath = requestUrl.split('?')[0].split('#')[0];
  let normalized = cleanPath;
  if (/^https?:\/\//i.test(cleanPath)) {
    try {
      normalized = new URL(cleanPath).pathname;
    } catch {
      normalized = cleanPath;
    }
  }

  let compiled = compiledPathCache.get(paths);
  if (!compiled) {
    compiled = Object.entries(paths)
      .map(([pattern, item]) => {
        const segments = pattern.split('/').filter(Boolean);
        const paramCount = segments.filter(s => s.startsWith('{') && s.endsWith('}')).length;
        const staticCount = segments.length - paramCount;
        const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regexStr = '^' + escaped.replace(/\\\{[^}]+\\\}/g, '[^/]+') + '/?$';
        return { pattern, regex: new RegExp(regexStr), item, staticCount, paramCount };
      })
      .sort((a, b) => {
        if (b.staticCount !== a.staticCount) return b.staticCount - a.staticCount;
        if (a.paramCount !== b.paramCount) return a.paramCount - b.paramCount;
        return b.pattern.length - a.pattern.length;
      });
    compiledPathCache.set(paths, compiled);
  }

  for (const entry of compiled) {
    if (entry.regex.test(normalized)) {
      return { pattern: entry.pattern, item: entry.item };
    }
  }
  return null;
}

function jsonSchemaToTs(
  rawSchema: JsonSchema | undefined,
  doc: OpenApiDocument,
  visited = new Set<string>()
): string {
  if (!rawSchema) return 'unknown';
  if (rawSchema.$ref) {
    if (visited.has(rawSchema.$ref)) return 'unknown';
    visited = new Set(visited).add(rawSchema.$ref);
  }
  const schema = resolveSchemaRef(rawSchema, doc);
  const nullable = schema.nullable ? ' | null' : '';

  if (schema.enum && schema.enum.length > 0) {
    return schema.enum.map(v => JSON.stringify(v)).join(' | ') + nullable;
  }
  if (schema.type === 'string') return `string${nullable}`;
  if (schema.type === 'number' || schema.type === 'integer') return `number${nullable}`;
  if (schema.type === 'boolean') return `boolean${nullable}`;
  if (schema.type === 'null') return 'null';
  if (schema.type === 'array') {
    return `Array<${jsonSchemaToTs(schema.items, doc, visited)}>${nullable}`;
  }
  if (schema.type === 'object' || schema.properties) {
    const props = schema.properties ?? {};
    const requiredSet = new Set(schema.required ?? []);
    const entries = Object.entries(props).map(([k, s]) => {
      const opt = requiredSet.has(k) ? '' : '?';
      return `${JSON.stringify(k)}${opt}: ${jsonSchemaToTs(s, doc, visited)}`;
    });
    return `{ ${entries.join('; ')} }${nullable}`;
  }
  return 'unknown';
}

function escapeTemplateLiteral(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

/**
 * Generates `src/yaffa-api.d.ts` from an OpenAPI 3.x JSON document,
 * augmenting `YaffaApiRegistry` (HTTP), `YaffaWsRegistry` (`x-yaffa-ws`), and `YaffaApiRoutes`.
 */
export function generateApiTypesFromOpenApi(doc: OpenApiDocument): string {
  const httpLines: string[] = [];
  const routeLines: string[] = [];
  for (const [routePath, methods] of Object.entries(doc.paths || {})) {
    const hasParam = /\{[^}]+\}/.test(routePath);
    const safePath = escapeTemplateLiteral(routePath);
    const tsTemplatePath = safePath.replace(/\{[^}]+\}/g, '${string}');
    const methodEntries: string[] = [];
    for (const [method, op] of Object.entries(methods || {})) {
      if (!op) continue;
      const upper = method.toUpperCase();
      const reqSchema = op.requestBody?.content?.['application/json']?.schema;
      const okResp = op.responses?.['200'] ?? op.responses?.['201'] ?? op.responses?.['204'];
      const resSchema = okResp?.content?.['application/json']?.schema;
      const bodyTs = jsonSchemaToTs(reqSchema, doc);
      const resTs = jsonSchemaToTs(resSchema, doc);
      if (hasParam) {
        httpLines.push(
          `    [key: \`${escapeTemplateLiteral(upper)} ${tsTemplatePath}\`]: { body: ${bodyTs}; response: ${resTs} };`
        );
      } else {
        httpLines.push(
          `    ${JSON.stringify(`${upper} ${routePath}`)}: { body: ${bodyTs}; response: ${resTs} };`
        );
      }
      methodEntries.push(
        `${JSON.stringify(method.toLowerCase())}: { body: ${bodyTs}; response: ${resTs} }`
      );
    }
    if (methodEntries.length > 0) {
      routeLines.push(`    ${JSON.stringify(routePath)}: { ${methodEntries.join('; ')} };`);
    }
  }

  const wsLines: string[] = [];
  for (const [eventName, cfg] of Object.entries(doc['x-yaffa-ws'] || {})) {
    wsLines.push(
      `    ${JSON.stringify(eventName)}: { send: ${jsonSchemaToTs(cfg.send, doc)}; receive: ${jsonSchemaToTs(cfg.receive, doc)} };`
    );
  }

  return [
    '// Auto-generated by Yaffa from OpenAPI 3.x schema — do not edit manually.',
    'export {};',
    '',
    'declare global {',
    '  interface YaffaApiRegistry {',
    ...httpLines,
    '  }',
    '  interface YaffaWsRegistry {',
    ...wsLines,
    '  }',
    '}',
    '',
    "declare module '@leroidespoissons/yaffa/http' {",
    '  interface YaffaApiRoutes {',
    ...routeLines,
    '  }',
    '}',
    ''
  ].join('\n');
}

/**
 * Creates a runtime WebSocket validator hook for `WebSocketClient.setSchemaValidator(...)`
 * backed by an OpenAPI 3.x document's `x-yaffa-ws` channel definitions.
 */
export function createWsSchemaValidator(
  doc: OpenApiDocument,
  mode: ApiSchemaValidationMode = 'strict'
) {
  return (direction: 'send' | 'receive', event: string, payload: unknown): void => {
    if (mode === 'off') return;
    const channel = doc['x-yaffa-ws']?.[event];
    const schema = direction === 'send' ? channel?.send : channel?.receive;
    if (!schema) return;
    const issues = validateAgainstJsonSchema(payload, schema, doc);
    if (issues.length > 0) {
      const err = new ApiSchemaValidationError(
        direction === 'send' ? 'ws-send' : 'ws-receive',
        event,
        issues
      );
      if (mode === 'strict') throw err;
      console.warn(err.message);
    }
  };
}
