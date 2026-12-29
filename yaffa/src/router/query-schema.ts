export type QueryFieldSchema<T = unknown> =
  | { type: 'string'; default?: string }
  | { type: 'number'; default?: number }
  | { type: 'boolean'; default?: boolean }
  | { parse: (raw: string | undefined) => T; default?: T };

export type QuerySchema = Record<string, QueryFieldSchema<any>>;

export type ParsedQuery<S extends QuerySchema> = {
  [K in keyof S]: S[K] extends { type: 'number' }
    ? number
    : S[K] extends { type: 'boolean' }
    ? boolean
    : S[K] extends { type: 'string' }
    ? string
    : S[K] extends { parse: (raw: string | undefined) => infer R }
    ? R
    : string;
};

/**
 * Parses raw URL query params (from `CurrentNavigation.query` or `URLSearchParams`)
 * into a strongly typed object according to a schema.
 *
 * @example
 * ```ts
 * const q = parseQueryParams(nav.query, {
 *   page: { type: 'number', default: 1 },
 *   active: { type: 'boolean', default: false },
 *   filter: { type: 'string', default: 'all' }
 * });
 * // q.page is number, q.active is boolean, q.filter is string
 * ```
 */
export function parseQueryParams<S extends QuerySchema>(
  raw: Record<string, string | undefined> | URLSearchParams,
  schema: S
): ParsedQuery<S> {
  const getVal = (key: string): string | undefined =>
    raw instanceof URLSearchParams ? (raw.get(key) ?? undefined) : raw[key];

  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(schema)) {
    const str = getVal(key);
    if ('parse' in def) {
      out[key] = str === undefined && 'default' in def ? def.default : def.parse(str);
    } else if (def.type === 'number') {
      const n = str !== undefined && str !== '' ? Number(str) : NaN;
      out[key] = Number.isNaN(n) ? (def.default ?? 0) : n;
    } else if (def.type === 'boolean') {
      if (str === undefined) out[key] = def.default ?? false;
      else out[key] = str === 'true' || str === '1' || str === '';
    } else {
      out[key] = str ?? def.default ?? '';
    }
  }
  return out as ParsedQuery<S>;
}
