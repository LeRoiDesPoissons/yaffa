import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const TOOL_ENTRIES: Record<'vite' | 'vitest', string> = {
  vite: 'vite/bin/vite.js',
  vitest: 'vitest/vitest.mjs'
};

/**
 * Runs a local project tool (`vite` or `vitest`) directly via Node without shell interpolation,
 * resolving across hoisted monorepo `node_modules` and forwarding any extra CLI arguments safely.
 */
export function runToolCommand(tool: 'vite' | 'vitest', args: string[] = []): number {
  const cwd = process.cwd();
  const localScript = path.resolve(cwd, 'node_modules', TOOL_ENTRIES[tool]);
  if (fs.existsSync(localScript)) {
    const result = spawnSync(process.execPath, [localScript, ...args], {
      stdio: 'inherit',
      cwd,
      shell: false
    });
    return result.status ?? 1;
  }

  try {
    const req = createRequire(path.join(cwd, 'package.json'));
    const resolved = req.resolve(TOOL_ENTRIES[tool]);
    const result = spawnSync(process.execPath, [resolved, ...args], {
      stdio: 'inherit',
      cwd,
      shell: false
    });
    return result.status ?? 1;
  } catch {
    // Fall back to PATH lookup
  }

  if (process.platform === 'win32') {
    const unsafeArg = args.find(a => /[&|<>^%!\r\n"]/.test(a));
    if (unsafeArg !== undefined) {
      console.error(`[yaffa] Refusing to pass unsafe Windows shell metacharacters in argument: ${unsafeArg}`);
      return 1;
    }
    const result = spawnSync('cmd.exe', ['/d', '/s', '/c', `${tool}.cmd`, ...args], {
      stdio: 'inherit',
      cwd,
      shell: false
    });
    return result.status ?? 1;
  }

  const result = spawnSync(tool, args, {
    stdio: 'inherit',
    cwd,
    shell: false
  });
  return result.status ?? 1;
}
