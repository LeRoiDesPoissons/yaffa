import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TOOL_ENTRIES: Record<'vite' | 'vitest', string> = {
  vite: path.join('node_modules', 'vite', 'bin', 'vite.js'),
  vitest: path.join('node_modules', 'vitest', 'vitest.mjs')
};

/**
 * Runs a local project tool (`vite` or `vitest`) directly via Node without shell interpolation,
 * forwarding any extra CLI arguments safely.
 */
export function runToolCommand(tool: 'vite' | 'vitest', args: string[] = []): number {
  const cwd = process.cwd();
  const localScript = path.resolve(cwd, TOOL_ENTRIES[tool]);
  if (fs.existsSync(localScript)) {
    const result = spawnSync(process.execPath, [localScript, ...args], {
      stdio: 'inherit',
      cwd,
      shell: false
    });
    return result.status ?? 1;
  }

  const bin = process.platform === 'win32' ? `${tool}.cmd` : tool;
  const result = spawnSync(bin, args, {
    stdio: 'inherit',
    cwd,
    shell: false
  });
  return result.status ?? 1;
}
