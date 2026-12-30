import fs from 'node:fs';
import path from 'node:path';
import { generateApiTypesFromOpenApi, OpenApiDocument } from '../http/schema/openapi-schema';

/**
 * Generates `src/yaffa-api.d.ts` from a local OpenAPI 3.x JSON file or a remote HTTP(S) URL.
 */
export async function runApiSync(schemaSource?: string, rootDir = process.cwd()): Promise<boolean> {
  if (!schemaSource) {
    console.error('Usage: yaffa api:sync <path-or-url-to-openapi.json>');
    return false;
  }

  let doc: OpenApiDocument;
  try {
    if (/^https?:\/\//i.test(schemaSource)) {
      const timeoutSignal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(15_000)
          : undefined;
      const res = await fetch(schemaSource, { headers: { Accept: 'application/json' }, signal: timeoutSignal });
      if (!res.ok) {
        console.error(`[yaffa api:sync] Failed to fetch schema from ${schemaSource}: HTTP ${res.status}`);
        return false;
      }
      doc = (await res.json()) as OpenApiDocument;
    } else {
      const absSchema = path.resolve(rootDir, schemaSource);
      if (!fs.existsSync(absSchema)) {
        console.error(`[yaffa api:sync] Schema file not found: ${absSchema}`);
        return false;
      }
      doc = JSON.parse(fs.readFileSync(absSchema, 'utf-8')) as OpenApiDocument;
    }
  } catch (err) {
    console.error(`[yaffa api:sync] Failed to load/parse OpenAPI schema from ${schemaSource}:`, err);
    return false;
  }

  if (!doc || typeof doc.openapi !== 'string' || typeof doc.paths !== 'object' || doc.paths === null) {
    console.error(`[yaffa api:sync] Invalid OpenAPI 3.x schema at ${schemaSource}: expected "openapi" string and "paths" object.`);
    return false;
  }

  const dts = generateApiTypesFromOpenApi(doc);
  const outPath = path.resolve(rootDir, 'src', 'yaffa-api.d.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, dts, 'utf-8');
  console.log(`[yaffa api:sync] Generated ${path.relative(rootDir, outPath)}`);
  return true;
}
