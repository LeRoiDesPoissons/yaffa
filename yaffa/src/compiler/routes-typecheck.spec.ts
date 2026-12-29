import { describe, it, expect } from 'vitest';
import {
  buildRouteUnionType,
  matchesRegisteredRoute,
  routePatternToTsType,
  ScannedRoute
} from './scan-project-routes';
import { validateTemplateTags } from './tag-validator';
import { typeCheckTemplate } from './typecheck';

const sampleRoutes: ScannedRoute[] = [
  { pattern: '/', target: 'TaskListComponent', sourceModule: 'AppModule', isWildcard: false },
  { pattern: '/tasks', target: '-> /', sourceModule: 'TasksModule', isWildcard: false },
  { pattern: '/tasks/:id', target: 'TaskDetailComponent', sourceModule: 'TasksModule', isWildcard: false },
  { pattern: '*', target: '-> /', sourceModule: 'AppModule', isWildcard: true }
];

describe('typesafe routing', () => {
  it('converts route patterns into TypeScript template literal types and excludes wildcards', () => {
    expect(routePatternToTsType('/')).toBe('"/"');
    expect(routePatternToTsType('/tasks/:id')).toBe('`/tasks/${string}`');
    expect(routePatternToTsType('/users/:uid/posts/:pid')).toBe('`/users/${string}/posts/${string}`');
    expect(buildRouteUnionType(sampleRoutes)).toBe('"/" | "/tasks" | `/tasks/${string}`');
  });

  it('matches valid static paths (with query/hash) and rejects unknown routes', () => {
    expect(matchesRegisteredRoute('/', sampleRoutes)).toBe(true);
    expect(matchesRegisteredRoute('/tasks', sampleRoutes)).toBe(true);
    expect(matchesRegisteredRoute('/tasks/42?tab=info', sampleRoutes)).toBe(true);
    expect(matchesRegisteredRoute('/tasks/42#top', sampleRoutes)).toBe(true);
    expect(matchesRegisteredRoute('/does-not-exist', sampleRoutes)).toBe(false);
    expect(matchesRegisteredRoute('/tasks/42/extra', sampleRoutes)).toBe(false);
  });

  it('reports [Invalid Route] on static <router-link to> pointing to an unknown path', () => {
    const registry = {
      selectorToComponent: new Map(),
      declaredComponents: new Set<string>(),
      routes: sampleRoutes
    };

    const okErrors = validateTemplateTags('ok.html', `<router-link to="/tasks/1">Go</router-link>`, registry);
    expect(okErrors).toEqual([]);

    const badErrors = validateTemplateTags('bad.html', `<router-link to="/missing">Go</router-link>`, registry);
    expect(badErrors).toHaveLength(1);
    expect(badErrors[0]).toContain('[Invalid Route]');
    expect(badErrors[0]).toContain('/missing');
  });

  it('typechecks dynamic <router-link [to]> expressions against registered routes', () => {
    const compCode = `export class CardComp { task = { id: 12 }; }`;

    const validConcat = typeCheckTemplate(
      'card.component.ts',
      compCode,
      'CardComp',
      `<router-link [to]="'/tasks/' + task.id">View</router-link>`,
      sampleRoutes
    );
    expect(validConcat).toEqual([]);

    const validTpl = typeCheckTemplate(
      'card.component.ts',
      compCode,
      'CardComp',
      '<router-link [to]="`/tasks/${task.id}`">View</router-link>',
      sampleRoutes
    );
    expect(validTpl).toEqual([]);

    const invalidConcat = typeCheckTemplate(
      'card.component.ts',
      compCode,
      'CardComp',
      `<router-link [to]="'/wrong/' + task.id">Broken</router-link>`,
      sampleRoutes
    );
    expect(invalidConcat.length).toBeGreaterThan(0);
    expect(invalidConcat[0]).toContain('is not assignable');

    const invalidStatic = typeCheckTemplate(
      'card.component.ts',
      compCode,
      'CardComp',
      `<router-link to="/nope">Broken</router-link>`,
      sampleRoutes
    );
    expect(invalidStatic.length).toBeGreaterThan(0);
    expect(invalidStatic[0]).toContain('is not assignable');
  });
});
