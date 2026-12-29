import fs from 'node:fs';
import path from 'node:path';
import { generateApiTypesFromOpenApi, OpenApiDocument } from '../http/schema/openapi-schema';

/**
 * Generates `src/yaffa-api.d.ts` from an OpenAPI 3.x JSON schema file.
 */
export function runApiSync(schemaPath?: string, rootDir = process.cwd()): boolean {
  if (!schemaPath) {
    console.error('Usage: yaffa api:sync <path-to-openapi.json>');
    return false;
  }
  const absSchema = path.resolve(rootDir, schemaPath);
  if (!fs.existsSync(absSchema)) {
    console.error(`[yaffa api:sync] Schema file not found: ${absSchema}`);
    return false;
  }

  const doc = JSON.parse(fs.readFileSync(absSchema, 'utf-8')) as OpenApiDocument;
  const dts = generateApiTypesFromOpenApi(doc);
  const outPath = path.resolve(rootDir, 'src', 'yaffa-api.d.ts');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, dts, 'utf-8');
  console.log(`[yaffa api:sync] Generated ${path.relative(rootDir, outPath)}`);
  return true;
}
