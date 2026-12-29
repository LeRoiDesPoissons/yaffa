import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type BumpType = 'patch' | 'minor' | 'major';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const yaffaDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(yaffaDir, '..');
const yaffaPkgPath = path.join(yaffaDir, 'package.json');
const extPkgPath = path.join(repoRoot, 'vscode-yaffa', 'package.json');

const isWin = process.platform === 'win32';

function run(cmd: string, args: string[], cwd: string) {
  const isWinCmd = isWin && /\.(cmd|bat)$/i.test(cmd);
  const res = isWinCmd
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `"${[cmd, ...args].map(a => (a.includes(' ') ? `"${a}"` : a)).join(' ')}"`], {
        cwd,
        stdio: 'inherit',
        windowsVerbatimArguments: true
      })
    : spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: false });

  if (res.error) throw res.error;
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const yarnCmd = isWin ? 'yarn.cmd' : 'yarn';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const bumpArg = process.argv[2] as BumpType | undefined;
if (bumpArg && !['patch', 'minor', 'major'].includes(bumpArg)) {
  console.error('Usage: node scripts/release.ts [patch|minor|major]');
  process.exit(1);
}

// 1. Run tests before bumping version or creating any tags
console.log('\n[release] Running test suites...');
run(yarnCmd, ['test'], yaffaDir);
run(yarnCmd, ['--cwd', '../vscode-yaffa', 'test'], yaffaDir);

// 2. Bump version if requested
if (bumpArg) {
  console.log(`\n[release] Bumping ${bumpArg} version...`);
  run(npmCmd, ['version', bumpArg, '--no-git-tag-version'], yaffaDir);
}

const pkg = JSON.parse(fs.readFileSync(yaffaPkgPath, 'utf-8')) as { version: string };
const version = pkg.version;
const tag = `v${version}`;

// Keep vscode-yaffa extension version in sync
if (fs.existsSync(extPkgPath)) {
  const extPkg = JSON.parse(fs.readFileSync(extPkgPath, 'utf-8')) as Record<string, unknown>;
  if (extPkg.version !== version) {
    extPkg.version = version;
    fs.writeFileSync(extPkgPath, `${JSON.stringify(extPkg, null, 2)}\n`, 'utf-8');
  }
}

// 3. Publish package (triggers prepack -> yarn build && yarn build:ide)
console.log(`\n[release] Publishing @leroidespoissons/yaffa@${version}...`);
run(npmCmd, ['publish'], yaffaDir);

// 4. Commit version bump, create annotated git tag, and push
console.log(`\n[release] Creating git tag ${tag}...`);
const filesToStage = ['yaffa/package.json'];
if (fs.existsSync(extPkgPath)) filesToStage.push('vscode-yaffa/package.json');

run('git', ['add', ...filesToStage], repoRoot);
const stagedDiff = execFileSync('git', ['diff', '--cached', '--name-only'], {
  cwd: repoRoot,
  encoding: 'utf-8'
}).trim();

if (stagedDiff) {
  run('git', ['commit', '-m', `chore(release): ${tag}`], repoRoot);
}

const existingTags = execFileSync('git', ['tag', '-l', tag], {
  cwd: repoRoot,
  encoding: 'utf-8'
}).trim();

if (!existingTags) {
  run('git', ['tag', '-a', tag, '-m', `Release ${tag}`], repoRoot);
}

run('git', ['push'], repoRoot);
run('git', ['push', 'origin', tag], repoRoot);

// 5. Create GitHub Release with auto-generated changelog if `gh` CLI is available
try {
  execFileSync('gh', ['--version'], { stdio: 'ignore' });
  console.log(`\n[release] Creating GitHub Release ${tag} with auto-generated changelog...`);
  run('gh', ['release', 'create', tag, '--title', tag, '--generate-notes'], repoRoot);
} catch {
  console.log(`\n[release] Tag ${tag} pushed. Create a GitHub Release at https://github.com/LeRoiDesPoissons/yaffa/releases/new?tag=${tag}`);
}

console.log(`\n[release] Released ${tag} successfully!`);
