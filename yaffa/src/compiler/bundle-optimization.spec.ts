import { describe, it, expect } from 'vitest';
import { buildYaffaManifest, computeIntegrity, yaffaManualChunks } from './bundle-optimizer';

describe('Client bundle optimization & manifest', () => {
  it('splits yaffa runtime and third-party vendor modules deterministically', () => {
    expect(yaffaManualChunks('/proj/node_modules/@leroidespoissons/yaffa/dist/core/index.js')).toBe('yaffa-runtime');
    expect(yaffaManualChunks('F:\\code\\yaf\\yaffa\\dist\\router\\index.js')).toBe('yaffa-runtime');
    expect(yaffaManualChunks('/proj/node_modules/zod/index.mjs')).toBe('vendor');
    expect(yaffaManualChunks('/proj/src/tasks/task-list.component.ts')).toBeUndefined();
  });

  it('produces identical SHA-256 integrity hashes and sorted manifest for identical bundle input', () => {
    const bundle = {
      'assets/index-abc.js': {
        type: 'chunk' as const,
        fileName: 'assets/index-abc.js',
        code: 'console.log("app");',
        isEntry: true,
        imports: ['assets/yaffa-runtime-xyz.js']
      },
      'assets/yaffa-runtime-xyz.js': {
        type: 'chunk' as const,
        fileName: 'assets/yaffa-runtime-xyz.js',
        code: 'export const v = 1;',
        isEntry: false,
        imports: []
      }
    };

    const m1 = buildYaffaManifest(bundle);
    const m2 = buildYaffaManifest(bundle);
    expect(JSON.stringify(m1)).toBe(JSON.stringify(m2));
    expect(m1.files['assets/index-abc.js'].integrity).toBe(computeIntegrity('console.log("app");'));
    expect(m1.files['assets/index-abc.js'].integrity.startsWith('sha256-')).toBe(true);
    expect(Object.keys(m1.files)).toEqual(['assets/index-abc.js', 'assets/yaffa-runtime-xyz.js']);
  });
});
