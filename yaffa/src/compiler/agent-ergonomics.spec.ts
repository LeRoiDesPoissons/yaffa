import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { compileTemplate } from './template-compiler';
import { typeCheckSourceFile, typeCheckTemplate } from './typecheck';
import { validateTemplateTags } from './tag-validator';
import { getForeignSyntaxHint } from './template-hints';
import { getDocsOutput } from '../cli/run-docs';
import { runNew } from '../cli/run-new';
import { runDoctor } from '../cli/run-doctor';
import * as coreExports from '../core';
import * as routerExports from '../router';
import * as storeExports from '../store';
import * as httpExports from '../http';
import * as wsExports from '../ws';
import * as formsExports from '../forms';
import * as testingExports from '../testing';
import * as viteExports from './index';
import type { SimpleChange } from '../core';
import type { OpenApiPathToTs } from '../http';
import type { WebSocketModuleConfig } from '../ws';
import type { YaffaPluginOptions } from './types';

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

      const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf-8'));
      expect(pkg.scripts.typecheck).toBe('tsc --noEmit');

      const npmrc = fs.readFileSync(path.join(appDir, '.npmrc'), 'utf-8');
      expect(npmrc).toContain('@leroidespoissons:registry=https://npm.pkg.github.com');

      expect(runDoctor(appDir)).toBe(true);
    } finally {
      logSpy.mockRestore();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('flags <suspense> as an invalid element suggesting <suspense-boundary>', () => {
    const errors = validateTemplateTags('test.html', '<suspense><div>Loading</div></suspense>', {
      selectorToComponent: new Map(),
      declaredComponents: new Set(),
      routes: []
    });
    expect(errors.some(e => e.includes('<suspense-boundary>'))).toBe(true);

    const valid = validateTemplateTags('test.html', '<suspense-boundary><div>OK</div></suspense-boundary>', {
      selectorToComponent: new Map(),
      declaredComponents: new Set(),
      routes: []
    });
    expect(valid).toEqual([]);
  });

  it('typechecks standalone non-component .ts files via typeCheckSourceFile()', () => {
    const badErrors = typeCheckSourceFile(
      'broken.service.ts',
      'export class BrokenService { getCount(): number { return "not-a-number"; } }'
    );
    expect(badErrors.length).toBeGreaterThan(0);
    expect(badErrors[0]).toContain('[Type Error]');

    const goodErrors = typeCheckSourceFile(
      'good.service.ts',
      'export class GoodService { getCount(): number { return 42; } }'
    );
    expect(goodErrors).toEqual([]);
  });

  it('keeps AGENTS.md subpath export table in sync with real runtime exports', () => {
    const agentsMd = fs.readFileSync(path.resolve(__dirname, '../../AGENTS.md'), 'utf-8');
    const subpathModules: Record<string, Record<string, unknown>> = {
      '@leroidespoissons/yaffa/core': coreExports,
      '@leroidespoissons/yaffa/router': routerExports,
      '@leroidespoissons/yaffa/store': storeExports,
      '@leroidespoissons/yaffa/http': httpExports,
      '@leroidespoissons/yaffa/ws': wsExports,
      '@leroidespoissons/yaffa/forms': formsExports,
      '@leroidespoissons/yaffa/testing': testingExports,
      '@leroidespoissons/yaffa/vite': viteExports
    };

    const typeOnlyExports = new Set(['SimpleChange', 'ComponentFixture']);

    for (const [subpath, mod] of Object.entries(subpathModules)) {
      const escaped = subpath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rowMatch = agentsMd.match(new RegExp(`\\|\\s*\`${escaped}\`\\s*\\|([^|\\n]+)\\|`));
      expect(rowMatch, `Missing table row for ${subpath} in AGENTS.md`).toBeTruthy();

      const symbols = [...rowMatch![1].matchAll(/`([^`]+)`/g)].map(m => m[1]);
      for (const rawSym of symbols) {
        if (rawSym.startsWith('<')) continue; // custom element tags like <router-outlet>
        const sym = rawSym.replace(/^@/, '');
        if (typeOnlyExports.has(sym)) continue;
        expect(
          sym in mod,
          `AGENTS.md lists \`${rawSym}\` under ${subpath}, but "${sym}" is not exported`
        ).toBe(true);
      }
    }
  });

  it('verifies documented AGENTS.md API signatures against real types', () => {
    // createAction<Payload>(type)
    const setFilter = storeExports.createAction<string>('SET_FILTER');
    const action = setFilter('open');
    expect(action).toEqual({ type: 'SET_FILTER', payload: 'open' });

    // FormValue<T> preserves FormArray and nested Form types
    const form = new formsExports.Form({
      title: new formsExports.FormField('Hello'),
      tags: new formsExports.FormArray([new formsExports.FormField('yaffa')]),
      meta: new formsExports.Form({ active: new formsExports.FormField(true) })
    });
    const tags: string[] = form.value.tags;
    const active: boolean = form.value.meta.active;
    expect(tags).toEqual(['yaffa']);
    expect(active).toBe(true);

    // SimpleChange uses { prev, current }
    const change: SimpleChange = { prev: 'a', current: 'b' };
    expect(change.prev).toBe('a');
    expect(change.current).toBe('b');

    // YaffaPluginOptions supports apiSchema & syncApiOnDev
    const pluginOpts: YaffaPluginOptions = { apiSchema: './openapi.json', syncApiOnDev: true };
    expect(pluginOpts.syncApiOnDev).toBe(true);

    // WebSocketModuleConfig handshakeAuth returns { payload }
    const wsConfig: WebSocketModuleConfig = {
      url: 'wss://example.com/ws',
      handshakeAuth: () => ({ payload: { token: 'abc' } })
    };
    expect(wsConfig.handshakeAuth?.()).toEqual({ payload: { token: 'abc' } });

    // OpenApiPathToTs turns {id} into ${string}
    const concretePath: OpenApiPathToTs<'/tasks/{id}/comments/{cid}'> = '/tasks/123/comments/456';
    expect(concretePath).toBe('/tasks/123/comments/456');

    // ResourceState uses reload() and abort()
    const res = coreExports.resource(async () => 'ok');
    expect(typeof res.reload).toBe('function');
    expect(typeof res.abort).toBe('function');
    res.abort();
  });

  it('reports HTML line:col on syntax hints and distinguishes component .ts [Type Error]', () => {
    const errs = typeCheckTemplate(
      'sample.component.ts',
      'export class SampleComp {\n  broken: number = "bad";\n}',
      'SampleComp',
      '<button (click)="broken">Go</button>',
      undefined,
      'sample.component.html'
    );
    expect(errs.some(e => e.includes('[Template Syntax Hint] in sample.component.html:1:'))).toBe(true);
    expect(errs.some(e => e.includes('[Type Error] in sample.component.ts:2:'))).toBe(true);
  });

  it('prefixes lazy loadModule routes in scanProjectRoutes()', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaffa-lazy-routes-'));
    try {
      const srcDir = path.join(tmpDir, 'src');
      fs.mkdirSync(path.join(srcDir, 'features', 'admin'), { recursive: true });
      fs.writeFileSync(
        path.join(srcDir, 'app.module.ts'),
        `import { Module } from '@leroidespoissons/yaffa/core';
@Module({
  routes: [
    { path: '/', component: 'home-page' },
    { path: '/admin', loadModule: () => import('./features/admin/admin.module') }
  ]
})
export class AppModule {}`
      );
      fs.writeFileSync(
        path.join(srcDir, 'features', 'admin', 'admin.module.ts'),
        `import { Module } from '@leroidespoissons/yaffa/core';
@Module({
  routes: [
    { path: '/', component: 'admin-home' },
    { path: '/settings', component: 'admin-settings' }
  ]
})
export class AdminModule {}`
      );

      const scanned = viteExports.scanProjectRoutes(srcDir);
      const patterns = scanned.map(r => r.pattern);
      expect(patterns).toContain('/admin');
      expect(patterns).toContain('/admin/settings');
      expect(patterns).not.toContain('/settings');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('lowers instance field initializers after constructor DI resolution so class fields can reference injected deps', () => {
    const transformed = viteExports.transformComponentClass(`
      import { Component } from '@leroidespoissons/yaffa/core';
      import { AppStore } from './app.store';

      @Component({ selector: 'task-list', templateUrl: './task-list.component.html' })
      export class TaskListComponent {
        constructor(private store: AppStore) {}
        filter = this.store.select('filter');
      }
    `);
    const storeAssignIdx = transformed.code.indexOf('this.store = store;');
    const filterAssignIdx = transformed.code.indexOf("this.filter = this.store.select('filter');");
    expect(storeAssignIdx).toBeGreaterThan(-1);
    expect(filterAssignIdx).toBeGreaterThan(storeAssignIdx);
  });

  it('supports nullish coalescing (??) inside *for iterable expressions in both compiler and typechecker', () => {
    const compiled = compileTemplate('<ul><li *for="c of comments.data() ?? []; trackBy: c.id">{{ c.text }}</li></ul>');
    expect(compiled.updateCode).toContain('((ctx.comments.data() ?? []) || [])');

    const errs = typeCheckTemplate(
      'comments.component.ts',
      'export class CommentsComp { comments = { data: (): Array<{ id: number; text: string }> | undefined => [] }; }',
      'CommentsComp',
      '<ul><li *for="c of comments.data() ?? []; trackBy: c.id">{{ c.text }}</li></ul>'
    );
    expect(errs).toEqual([]);
  });
});
