import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { YaffaLanguageService } from '../../yaffa/src/lsp/language-service';

const demoRoot = path.resolve(__dirname, '..', '..', 'demo');
const tasksPageHtmlPath = path.join(demoRoot, 'src', 'features', 'tasks', 'tasks-page.component.html');
const taskCardHtmlPath = path.join(demoRoot, 'src', 'features', 'tasks', 'task-card.component.html');

describe('YaffaLanguageService (against demo workspace)', () => {
  let svc: YaffaLanguageService;
  let tasksPageHtml: string;
  let taskCardHtml: string;

  beforeAll(() => {
    svc = new YaffaLanguageService(demoRoot);
    tasksPageHtml = fs.readFileSync(tasksPageHtmlPath, 'utf-8');
    taskCardHtml = fs.readFileSync(taskCardHtmlPath, 'utf-8');
  });

  afterAll(() => {
    svc.dispose();
  });

  it('provides TypeScript type info on hover for component properties, getters, methods, and *for loop items', () => {
    const filterOffset = tasksPageHtml.indexOf('filter()') + 2;
    const filterHover = svc.getHover(tasksPageHtmlPath, tasksPageHtml, filterOffset);
    expect(filterHover?.markdown).toContain('TaskFilter');

    const applyFilterOffset = tasksPageHtml.indexOf('applyFilter') + 2;
    const applyFilterHover = svc.getHover(tasksPageHtmlPath, tasksPageHtml, applyFilterOffset);
    expect(applyFilterHover?.markdown).toContain('applyFilter');

    const titleOffset = taskCardHtml.indexOf('task.title') + 6;
    const titleHover = svc.getHover(taskCardHtmlPath, taskCardHtml, titleOffset);
    expect(titleHover?.markdown).toContain('title: string');
  });

  it('provides JSDoc hover tooltips when component properties are documented', () => {
    const taskCardTs = path.join(demoRoot, 'src', 'features', 'tasks', 'task-card.component.ts');
    const orig = fs.readFileSync(taskCardTs, 'utf-8');
    svc.updateOpenFile(
      taskCardTs,
      orig.replace('@Prop() task!: Task;', '/** The task item displayed in this card. */\n  @Prop() task!: Task;')
    );

    const taskOffset = taskCardHtml.indexOf('task.title') + 1;
    const hover = svc.getHover(taskCardHtmlPath, taskCardHtml, taskOffset);
    expect(hover?.markdown).toContain('The task item displayed in this card.');
    svc.clearOpenFile(taskCardTs);
  });

  it('provides autocomplete for component members, nested properties, child @Prop/@Emit, pipes, and routes', () => {
    // Component member completion inside {{ ... }}
    const snippet = '<p>{{  }}</p>';
    const rootCompletions = svc.getCompletions(tasksPageHtmlPath, snippet, 6);
    expect(rootCompletions.some(c => c.label === 'filter')).toBe(true);
    expect(rootCompletions.some(c => c.label === 'applyFilter')).toBe(true);
    expect(rootCompletions.some(c => c.label === 'searchDraft')).toBe(true);

    // Nested member completion on `task.`
    const memberSnippet = '<p>{{ task. }}</p>';
    const memberCompletions = svc.getCompletions(taskCardHtmlPath, memberSnippet, 11);
    expect(memberCompletions.some(c => c.label === 'title' && c.detail?.includes('string'))).toBe(true);
    expect(memberCompletions.some(c => c.label === 'status')).toBe(true);

    // Child component @Prop/@Emit attribute completions on `<task-card `
    const attrSnippet = '<task-card ></task-card>';
    const attrCompletions = svc.getCompletions(tasksPageHtmlPath, attrSnippet, 11);
    expect(attrCompletions.some(c => c.label === '[task]')).toBe(true);
    expect(attrCompletions.some(c => c.label === '@statusChange')).toBe(true);
    expect(attrCompletions.some(c => c.label === '@remove')).toBe(true);

    // Route completions inside `<router-link to="">`
    const routeSnippet = '<router-link to=""></router-link>';
    const routeCompletions = svc.getCompletions(tasksPageHtmlPath, routeSnippet, 17);
    expect(routeCompletions.some(c => c.label === '/tasks/:id')).toBe(true);

    // Pipe completions after `|`
    const pipeSnippet = '<p>{{ task.title |  }}</p>';
    const pipeCompletions = svc.getCompletions(taskCardHtmlPath, pipeSnippet, 19);
    expect(pipeCompletions.some(c => c.label === 'uppercase')).toBe(true);
  });

  it('resolves Go-to-Definition from template expressions and custom tags to .ts files', () => {
    const applyFilterOffset = tasksPageHtml.indexOf('applyFilter') + 2;
    const def = svc.getDefinition(tasksPageHtmlPath, tasksPageHtml, applyFilterOffset);
    expect(def?.filePath.replace(/\\/g, '/')).toContain('tasks-page.component.ts');

    const tagOffset = tasksPageHtml.indexOf('<task-card') + 3;
    const tagDef = svc.getDefinition(tasksPageHtmlPath, tasksPageHtml, tagOffset);
    expect(tagDef?.filePath.replace(/\\/g, '/')).toContain('task-card.component.ts');
  });

  it('reports live diagnostics on invalid routes, unknown tags, and nonexistent properties', () => {
    expect(svc.getDiagnostics(tasksPageHtmlPath, tasksPageHtml)).toEqual([]);

    const brokenHtml = `
      <router-link to="/no-such-route">Bad</router-link>
      <missing-widget></missing-widget>
      <p>{{ doesNotExist }}</p>
    `;
    const diags = svc.getDiagnostics(tasksPageHtmlPath, brokenHtml);
    expect(diags.some(d => d.message.includes('Invalid route "/no-such-route"'))).toBe(true);
    expect(diags.some(d => d.message.includes('Unknown element <missing-widget>'))).toBe(true);
    expect(diags.some(d => d.message.includes('doesNotExist'))).toBe(true);
  });
});
