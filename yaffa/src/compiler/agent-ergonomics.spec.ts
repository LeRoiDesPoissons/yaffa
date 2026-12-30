import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { compileTemplate } from './template-compiler';
import { typeCheckTemplate } from './typecheck';
import { getForeignSyntaxHint } from './template-hints';
import { getDocsOutput } from '../cli/run-docs';
import { runNew } from '../cli/run-new';

describe('AI & Agent Ergonomics', () => {
  it('detects Angular and Vue template syntax false friends with actionable hints', () => {
    expect(getForeignSyntaxHint('div', '*ngIf')).toContain('*if');
    expect(getForeignSyntaxHint('li', '*ngFor')).toContain('*for');
    expect(getForeignSyntaxHint('button', '(click)')).toContain('@click');
    expect(getForeignSyntaxHint('input', '[(ngModel)]')).toContain('[(value)]');
    expect(getForeignSyntaxHint('div', 'v-if')).toContain('*if');
    expect(getForeignSyntaxHint('input', 'v-model')).toContain('[(value)]');
    expect(getForeignSyntaxHint('button', 'v-on:click')).toContain('@click');
    expect(getForeignSyntaxHint('button', ':disabled')).toContain('[disabled]');

    // Valid Yaffa & XML attributes produce no false positives
    expect(getForeignSyntaxHint('button', '@click')).toBeNull();
    expect(getForeignSyntaxHint('div', '*if')).toBeNull();
    expect(getForeignSyntaxHint('use', 'xlink:href')).toBeNull();
    expect(getForeignSyntaxHint('input', '[(value)]')).toBeNull();
  });

  it('throws helpful compiler errors and reports typecheck hints for Angular/Vue syntax', () => {
    expect(() => compileTemplate('<button (click)="save()">Save</button>')).toThrow(/Did you mean "@click"/);
    expect(() => compileTemplate('<div *ngIf="ok">Hi</div>')).toThrow(/Did you mean "\*if"/);
    expect(() => compileTemplate('<input v-model="name" />')).toThrow(/Did you mean "\[\(value\)\]"/);

    const errs = typeCheckTemplate(
      'sample.component.ts',
      'export class SampleComp { ok = true; save() {} }',
      'SampleComp',
      '<button (click)="save()" *ngIf="ok">Save</button>'
    );
    expect(errs.some(e => e.includes('Did you mean "@click"'))).toBe(true);
    expect(errs.some(e => e.includes('Did you mean "*if"'))).toBe(true);
  });

  it('serves bundled AGENTS.md, llms.txt, topic list, and section filtering via getDocsOutput()', () => {
    const full = getDocsOutput();
    expect(full.ok).toBe(true);
    expect(full.text).toContain('Angular / Vue → Yaffa False Friends');

    const llms = getDocsOutput(undefined, 'llms');
    expect(llms.ok).toBe(true);
    expect(llms.text).toContain('@leroidespoissons/yaffa/core');

    const list = getDocsOutput('list');
    expect(list.ok).toBe(true);
    expect(list.text).toContain('Store (State Management)');

    const storeSection = getDocsOutput('store');
    expect(storeSection.ok).toBe(true);
    expect(storeSection.text).toContain('createEntityAdapter');
    expect(storeSection.text).not.toContain('## Forms');

    const missing = getDocsOutput('nonexistent-topic-xyz');
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain('Available topics');
  });

  it('scaffolds an AGENTS.md pointer file in yaffa new', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaffa-new-agents-'));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const appDir = path.join(tmpDir, 'my-agent-app');
      runNew(appDir, false);
      const agentsPath = path.join(appDir, 'AGENTS.md');
      expect(fs.existsSync(agentsPath)).toBe(true);
      const content = fs.readFileSync(agentsPath, 'utf-8');
      expect(content).toContain('node_modules/@leroidespoissons/yaffa/AGENTS.md');
      expect(content).toContain('npx yaffa docs');
    } finally {
      logSpy.mockRestore();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
