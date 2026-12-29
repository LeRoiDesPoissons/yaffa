import { createHash } from 'node:crypto';

export interface YaffaManifestEntry {
  file: string;
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  size: number;
  integrity: string;
  imports?: string[];
}

export interface YaffaBuildManifest {
  version: 1;
  files: Record<string, YaffaManifestEntry>;
}

/**
 * Deterministic chunk splitter for Yaffa applications:
 * - `@leroidespoissons/yaffa` -> `yaffa-runtime`
 * - Third-party `node_modules` -> `vendor`
 * - App/lazy chunks -> handled automatically by Vite/Rolldown
 */
export function yaffaManualChunks(id: string): string | undefined {
  const normalized = id.replace(/\\/g, '/');
  if (
    normalized.includes('/@leroidespoissons/yaffa/') ||
    normalized.includes('/yaffa/dist/')
  ) {
    return 'yaffa-runtime';
  }
  if (normalized.includes('/node_modules/')) {
    return 'vendor';
  }
  return undefined;
}

/**
 * Computes a deterministic SHA-256 SRI checksum (`sha256-<base64>`).
 */
export function computeIntegrity(content: string | Uint8Array): string {
  const hash = createHash('sha256').update(content).digest('base64');
  return `sha256-${hash}`;
}

/**
 * Builds a deterministic, sorted `yaffa-manifest.json` with SHA-256 integrity checksums
 * and byte sizes for every emitted chunk and asset.
 */
export function buildYaffaManifest(
  bundle: Record<
    string,
    | { type: 'chunk'; fileName: string; code: string; isEntry?: boolean; imports?: string[] }
    | { type: 'asset'; fileName: string; source: string | Uint8Array }
  >
): YaffaBuildManifest {
  const files: Record<string, YaffaManifestEntry> = {};
  const sortedNames = Object.keys(bundle).sort();

  for (const name of sortedNames) {
    const item = bundle[name];
    if (item.type === 'chunk') {
      const bytes = Buffer.byteLength(item.code, 'utf-8');
      files[item.fileName] = {
        file: item.fileName,
        type: 'chunk',
        isEntry: Boolean(item.isEntry),
        size: bytes,
        integrity: computeIntegrity(item.code),
        imports: item.imports ? [...item.imports].sort() : []
      };
    } else {
      const raw = typeof item.source === 'string' ? item.source : new Uint8Array(item.source);
      const bytes = typeof raw === 'string' ? Buffer.byteLength(raw, 'utf-8') : raw.byteLength;
      files[item.fileName] = {
        file: item.fileName,
        type: 'asset',
        size: bytes,
        integrity: computeIntegrity(raw)
      };
    }
  }

  return { version: 1, files };
}
