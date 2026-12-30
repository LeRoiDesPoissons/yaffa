import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function resolvePackageDoc(filename: 'AGENTS.md' | 'llms.txt'): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '..', '..', filename),
    path.resolve(here, '..', filename),
    path.resolve(process.cwd(), 'node_modules', '@leroidespoissons', 'yaffa', filename),
    path.resolve(process.cwd(), filename)
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function extractDocSections(markdown: string): Array<{ title: string; content: string }> {
  const lines = markdown.split(/\r?\n/);
  const sections: Array<{ title: string; content: string }> = [];
  let currentTitle: string | null = null;
  let buffer: string[] = [];

  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (currentTitle !== null) {
        sections.push({ title: currentTitle, content: buffer.join('\n').trim() });
      }
      currentTitle = line.slice(3).trim();
      buffer = [line];
    } else if (currentTitle !== null) {
      buffer.push(line);
    }
  }
  if (currentTitle !== null) {
    sections.push({ title: currentTitle, content: buffer.join('\n').trim() });
  }
  return sections;
}

export function getDocsOutput(topic?: string, mode: 'docs' | 'llms' = 'docs'): { ok: boolean; text: string } {
  const filename = mode === 'llms' ? 'llms.txt' : 'AGENTS.md';
  const docPath = resolvePackageDoc(filename);
  if (!docPath) {
    return {
      ok: false,
      text: `[yaffa docs] Could not find ${filename} in the installed @leroidespoissons/yaffa package.`
    };
  }

  const content = fs.readFileSync(docPath, 'utf-8');
  if (mode === 'llms' || !topic) {
    return { ok: true, text: content };
  }

  const sections = extractDocSections(content);
  const query = topic.trim().toLowerCase();

  if (query === 'list' || query === '--list') {
    const listText = [
      'Available Yaffa documentation topics (use `yaffa docs <topic>`):',
      ...sections.map(s => `  - ${s.title}`)
    ].join('\n');
    return { ok: true, text: listText };
  }

  const matches = sections.filter(s => s.title.toLowerCase().includes(query));
  if (matches.length === 0) {
    const listText = [
      `[yaffa docs] No section matched "${topic}". Available topics:`,
      ...sections.map(s => `  - ${s.title}`)
    ].join('\n');
    return { ok: false, text: listText };
  }

  return { ok: true, text: matches.map(m => m.content).join('\n\n---\n\n') };
}

export function runDocs(topic?: string, mode: 'docs' | 'llms' = 'docs'): boolean {
  const result = getDocsOutput(topic, mode);
  if (result.ok) {
    console.log(result.text);
  } else {
    console.error(result.text);
  }
  return result.ok;
}
