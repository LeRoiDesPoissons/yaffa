import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wikiSrcDir = path.resolve(__dirname, '..', '..', 'wiki');
const wikiRepoUrl = 'git@github.com:LeRoiDesPoissons/yaffa.wiki.git';

if (!fs.existsSync(wikiSrcDir)) {
  console.error(`[publish:wiki] Wiki directory not found at ${wikiSrcDir}`);
  process.exit(1);
}

const tmpDir: string = fs.mkdtempSync(path.join(os.tmpdir(), 'yaffa-wiki-'));

try {
  console.log('[publish:wiki] Cloning wiki repository...');
  execFileSync('git', ['clone', wikiRepoUrl, tmpDir], { stdio: 'inherit' });

  const mdFiles: string[] = fs.readdirSync(wikiSrcDir).filter((f: string) => f.endsWith('.md'));
  for (const file of mdFiles) {
    fs.copyFileSync(path.join(wikiSrcDir, file), path.join(tmpDir, file));
  }

  execFileSync('git', ['add', '-A'], { cwd: tmpDir, stdio: 'inherit' });
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: tmpDir, encoding: 'utf-8' }).trim();

  if (!status) {
    console.log('[publish:wiki] Wiki is already up to date.');
    process.exit(0);
  }

  execFileSync('git', ['commit', '-m', 'docs: update wiki pages'], { cwd: tmpDir, stdio: 'inherit' });
  execFileSync('git', ['push'], { cwd: tmpDir, stdio: 'inherit' });
  console.log('[publish:wiki] Wiki published successfully.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
