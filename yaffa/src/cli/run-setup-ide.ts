import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const colors = {
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`
};

const DEFAULT_EDITORS = ['code', 'cursor', 'antigravity'];

function findBundledVsix(): string | null {
  const cliDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(cliDir, '..', '..', 'ide', 'vscode-yaffa.vsix'),
    path.resolve(cliDir, '..', '..', '..', 'vscode-yaffa', 'vscode-yaffa-2.0.0.vsix')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveEditorPath(editorCmd: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(editorCmd)) return null;
  const isWin = process.platform === 'win32';
  const locator = isWin ? 'where.exe' : 'which';
  const res = spawnSync(locator, [editorCmd], {
    stdio: 'pipe',
    encoding: 'utf-8',
    shell: false
  });
  if (res.error || res.status !== 0 || !res.stdout) return null;
  const lines = res.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (isWin) {
    return lines.find(l => /\.(cmd|exe)$/i.test(l)) ?? lines[0];
  }
  return lines[0];
}

function tryInstallInEditor(editorCmd: string, vsixPath: string): boolean {
  const resolved = resolveEditorPath(editorCmd);
  if (!resolved) return false;

  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved);
  if (isWinCmd && (/[&|<>^%!\r\n"]/.test(resolved) || /[&|<>^%!\r\n"]/.test(vsixPath))) {
    return false;
  }
  const install = isWinCmd
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `""${resolved}" --install-extension "${vsixPath}" --force"`], {
        stdio: 'pipe',
        encoding: 'utf-8',
        windowsVerbatimArguments: true
      })
    : spawnSync(resolved, ['--install-extension', vsixPath, '--force'], {
        stdio: 'pipe',
        encoding: 'utf-8',
        shell: false
      });

  return !install.error && install.status === 0;
}

/**
 * Installs the bundled Yaffa VS Code language extension (`vscode-yaffa.vsix`) into detected
 * VS Code-compatible editors (`code`, `cursor`, `antigravity`).
 */
export function runSetupIde(options: { silent?: boolean; editor?: string } = {}): boolean {
  const { silent = false, editor } = options;

  if (silent && (process.env.CI === 'true' || process.env.YAFFA_SKIP_IDE_SETUP === '1')) {
    return true;
  }

  const vsixPath = findBundledVsix();
  if (!vsixPath) {
    if (!silent) {
      console.error(`${colors.red('[yaffa setup-ide]')} Bundled vscode-yaffa.vsix not found.`);
    }
    return false;
  }

  const editors = editor ? [editor] : DEFAULT_EDITORS;
  const installed: string[] = [];

  for (const ed of editors) {
    if (tryInstallInEditor(ed, vsixPath)) {
      installed.push(ed);
    }
  }

  if (installed.length > 0) {
    console.log(
      `${colors.green('[yaffa setup-ide]')} Installed Yaffa Language Support into: ${colors.cyan(installed.join(', '))}`
    );
    return true;
  }

  if (!silent) {
    console.log(
      `${colors.yellow('[yaffa setup-ide]')} Could not find any editor CLI (${editors.join(', ')}) on PATH.`
    );
    console.log(`  Install manually with: ${colors.cyan(`code --install-extension "${vsixPath}"`)}`);
  }
  return silent;
}
