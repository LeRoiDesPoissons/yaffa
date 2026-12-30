import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from '@typescript/typescript6';
import {
  findComponentForHtml,
  IndexedComponent,
  matchesRoute,
  scanWorkspaceIndex,
  WorkspaceIndex
} from './project-index';
import {
  extractTemplateSpans,
  getTemplateCursorContext,
  LoopLocal,
  rewriteExpressionWithOffsets
} from './template-context';

export interface YaffaHoverResult {
  markdown: string;
  start?: number;
  end?: number;
}

export interface YaffaCompletionItem {
  label: string;
  kind: 'property' | 'method' | 'variable' | 'component' | 'directive' | 'pipe' | 'route' | 'event';
  detail?: string;
  documentation?: string;
  insertText?: string;
  replaceStart?: number;
  replaceEnd?: number;
}

export interface YaffaDefinitionLocation {
  filePath: string;
  start: number;
  length: number;
}

export interface YaffaDiagnostic {
  start: number;
  length: number;
  message: string;
  severity: 'error' | 'warning';
}

const BUILTIN_TAGS = new Set([
  'router-outlet',
  'router-link',
  'slot',
  'modal-dialog',
  'tooltip-overlay',
  'error-boundary',
  'suspense-boundary',
  'devtools-overlay'
]);

const YAFFA_DIRECTIVES: YaffaCompletionItem[] = [
  {
    label: '*if',
    kind: 'directive',
    detail: 'Yaffa conditional',
    documentation: 'Conditionally renders this element when the expression is truthy (pairs with an adjacent `*else` sibling).\n\n**Example**\n```html\n<p *if="state.loading">Loading...</p>\n<p *else>Ready</p>\n```',
    insertText: '*if="$1"'
  },
  {
    label: '*else',
    kind: 'directive',
    detail: 'Yaffa conditional fallback',
    documentation: 'Renders when the immediately preceding `*if` / `*else-if` sibling evaluates to falsy.\n\n**Example**\n```html\n<div *if="user">{{ user.name }}</div>\n<div *else>Guest</div>\n```',
    insertText: '*else'
  },
  {
    label: '*else-if',
    kind: 'directive',
    detail: 'Yaffa chained conditional',
    documentation: 'Chains an additional condition after `*if` or another `*else-if`.\n\n**Example**\n```html\n<p *if="status === \'loading\'">Loading...</p>\n<p *else-if="status === \'error\'">Failed</p>\n<p *else>Ready</p>\n```',
    insertText: '*else-if="$1"'
  },
  {
    label: '*switch',
    kind: 'directive',
    detail: 'Yaffa switch container',
    documentation: 'Matches child `*case` / `*default` elements against an expression.\n\n**Example**\n```html\n<div *switch="status">\n  <span *case="\'ok\'">Done</span>\n  <span *default>Pending</span>\n</div>\n```',
    insertText: '*switch="$1"'
  },
  {
    label: '*case',
    kind: 'directive',
    detail: 'Yaffa switch case',
    documentation: 'Renders inside a `*switch` container when the switch expression equals this value.',
    insertText: '*case="$1"'
  },
  {
    label: '*default',
    kind: 'directive',
    detail: 'Yaffa switch default',
    documentation: 'Fallback branch inside a `*switch` container when no `*case` matches.',
    insertText: '*default'
  },
  {
    label: '*empty',
    kind: 'directive',
    detail: 'Yaffa *for empty fallback',
    documentation: 'Renders immediately after a `*for` sibling when the iterated list is empty.\n\n**Example**\n```html\n<li *for="item of items">{{ item }}</li>\n<li *empty>No items yet</li>\n```',
    insertText: '*empty'
  },
  {
    label: '*defer',
    kind: 'directive',
    detail: 'Yaffa deferred rendering',
    documentation: 'Defers mounting this element until `viewport`, `idle`, or `interaction`.\n\n**Example**\n```html\n<heavy-chart *defer="viewport"></heavy-chart>\n```',
    insertText: '*defer="$1"'
  },
  {
    label: '*for',
    kind: 'directive',
    detail: 'Yaffa keyed loop',
    documentation: 'Repeats this element for each item with keyed DOM reconciliation and optional `index as i`.\n\n**Example**\n```html\n<task-card *for="item of state.items; index as i; trackBy: item.id" [task]="item"></task-card>\n```',
    insertText: '*for="$1 of $2; trackBy: $1.id"'
  },
  {
    label: '[class.]',
    kind: 'directive',
    detail: 'Class toggle binding',
    documentation: 'Toggles a CSS class on the element when the expression is truthy.\n\n**Example**\n```html\n<button [class.active]="selectedFilter === \'all\'">All</button>\n```',
    insertText: '[class.$1]="$2"'
  },
  {
    label: '[style.]',
    kind: 'directive',
    detail: 'Style property binding',
    documentation: 'Sets an inline CSS property (supports both camelCase and kebab-case).\n\n**Example**\n```html\n<span [style.color]="statusColor" [style.background-color]="bgColor">Status</span>\n```',
    insertText: '[style.$1]="$2"'
  },
  {
    label: '[attr.]',
    kind: 'directive',
    detail: 'HTML attribute binding',
    documentation: 'Sets an HTML attribute, or removes it when the value is `false`, `null`, or `undefined`.\n\n**Example**\n```html\n<button [attr.aria-label]="label" [attr.data-id]="item.id">Save</button>\n```',
    insertText: '[attr.$1]="$2"'
  },
  {
    label: '[formControl]',
    kind: 'directive',
    detail: 'Yaffa reactive form binding',
    documentation: 'Two-way binds an `<input>`, `<select>`, or checkbox to a `FormField` (syncs both user input and programmatic `setValue()`/`reset()`/`markAllAsTouched()`).\n\n**Example**\n```html\n<input [formControl]="taskForm.controls.title" />\n```',
    insertText: '[formControl]="$1"'
  },
  {
    label: '[(value)]',
    kind: 'directive',
    detail: 'Yaffa two-way binding',
    documentation: 'Two-way binds a component property to a native input/select or a child `@Model()` property.\n\n**Example**\n```html\n<input [(value)]="searchQuery" />\n<search-box [(value)]="searchQuery"></search-box>\n```',
    insertText: '[(value)]="$1"'
  },
  {
    label: '[(checked)]',
    kind: 'directive',
    detail: 'Yaffa two-way checkbox binding',
    documentation: 'Two-way binds a boolean component property to a checkbox `checked` state.\n\n**Example**\n```html\n<input type="checkbox" [(checked)]="isDone" />\n```',
    insertText: '[(checked)]="$1"'
  },
  {
    label: '#ref',
    kind: 'directive',
    detail: 'Yaffa template reference',
    documentation: 'Registers an element or child component reference accessible via `@ViewChild(\'refName\')`.\n\n**Example**\n```html\n<input #searchInput type="text" />\n```',
    insertText: '#$1'
  },
  {
    label: 'use:clickOutside',
    kind: 'directive',
    detail: 'Built-in Yaffa directive',
    documentation: 'Invokes a handler when a click occurs outside this element (Shadow DOM aware).\n\n**Example**\n```html\n<div use:clickOutside="closeMenu">...</div>\n```',
    insertText: 'use:clickOutside="$1"'
  },
  {
    label: 'use:tooltip',
    kind: 'directive',
    detail: 'Built-in Yaffa directive',
    documentation: 'Shows a floating tooltip on hover/focus rendered in `document.body`.\n\n**Example**\n```html\n<button use:tooltip="\'Delete task\'">Delete</button>\n```',
    insertText: 'use:tooltip="$1"'
  },
  {
    label: 'use:autofocus',
    kind: 'directive',
    detail: 'Built-in Yaffa directive',
    documentation: 'Automatically focuses the element when mounted.\n\n**Example**\n```html\n<input use:autofocus type="text" />\n```',
    insertText: 'use:autofocus'
  },
  {
    label: 'use:trapFocus',
    kind: 'directive',
    detail: 'Built-in Yaffa directive',
    documentation: 'Traps Tab / Shift+Tab keyboard focus inside this element while active.\n\n**Example**\n```html\n<div use:trapFocus="isModalOpen">...</div>\n```',
    insertText: 'use:trapFocus="$1"'
  },
  {
    label: 'use:intersectionObserver',
    kind: 'directive',
    detail: 'Built-in Yaffa directive',
    documentation: 'Observes element visibility with `IntersectionObserver`.\n\n**Example**\n```html\n<section use:intersectionObserver="onVisible">...</section>\n```',
    insertText: 'use:intersectionObserver="$1"'
  }
];

const ROUTER_LINK_ATTRS: YaffaCompletionItem[] = [
  {
    label: 'to',
    kind: 'property',
    detail: 'RegisteredRoutePath',
    documentation: 'Static route path to navigate to (validated at build time against registered routes).\n\n**Example**\n```html\n<router-link to="/tasks/1">Sample #1</router-link>\n```',
    insertText: 'to="$1"'
  },
  {
    label: '[to]',
    kind: 'property',
    detail: 'RegisteredRoutePath',
    documentation: 'Dynamic route path expression (typechecked against registered routes).\n\n**Example**\n```html\n<router-link [to]="\'/tasks/\' + task.id">{{ task.title }}</router-link>\n```',
    insertText: '[to]="$1"'
  },
  {
    label: 'prefetch',
    kind: 'property',
    detail: `'hover'`,
    documentation: 'Prefetches lazy route chunks on hover or focus.\n\n**Example**\n```html\n<router-link to="/analytics" prefetch="hover">Analytics</router-link>\n```',
    insertText: 'prefetch="hover"'
  },
  {
    label: '[query]',
    kind: 'property',
    detail: 'QueryParams',
    documentation: 'Query parameters object serialized onto `<a href>` and passed to `Router.navigate()`.\n\n**Example**\n```html\n<router-link to="/tasks" [query]="{ filter: \'active\', page: 1 }">Active</router-link>\n```',
    insertText: '[query]="{ $1 }"'
  },
  {
    label: 'replace',
    kind: 'property',
    detail: 'boolean',
    documentation: 'Replaces the current browser history entry instead of pushing a new one.\n\n**Example**\n```html\n<router-link to="/" replace>Home</router-link>\n```',
    insertText: 'replace'
  },
  {
    label: 'merge-query',
    kind: 'property',
    detail: 'boolean',
    documentation: 'Merges `[query]` with existing URL query parameters (`null`/`undefined` removes a key).\n\n**Example**\n```html\n<router-link to="/tasks" [query]="{ page: 2 }" merge-query>Next Page</router-link>\n```',
    insertText: 'merge-query'
  }
];

const SLOT_ATTRS: YaffaCompletionItem[] = [
  {
    label: 'name',
    kind: 'property',
    detail: 'string',
    documentation: 'Named content projection slot matched by `<el slot="name">` in parent templates.\n\n**Example**\n```html\n<header><slot name="header"></slot></header>\n```',
    insertText: 'name="$1"'
  }
];

function formatJsDoc(
  docs: ts.SymbolDisplayPart[] | undefined,
  tags: ts.JSDocTagInfo[] | undefined
): string {
  const parts: string[] = [];
  if (docs && docs.length > 0) {
    parts.push(ts.displayPartsToString(docs));
  }
  if (tags && tags.length > 0) {
    for (const tag of tags) {
      const text = tag.text ? ts.displayPartsToString(tag.text) : '';
      if (tag.name === 'example' && text) {
        parts.push(`**Example**\n${text}`);
      } else {
        parts.push(`*@${tag.name}*${text ? ` — ${text}` : ''}`);
      }
    }
  }
  return parts.join('\n\n').trim();
}

function buildLocalsPreamble(locals: LoopLocal[]): { prefix: string; suffix: string } {
  let prefix = '';
  let suffix = '';
  const outerNames: string[] = [];
  for (const loc of locals) {
    const rewrittenList = rewriteExpressionWithOffsets(loc.listExpr, outerNames).code;
    prefix += `for (const ${loc.name} of (${rewrittenList} || [])) {\n`;
    outerNames.push(loc.name);
    if (loc.indexName) {
      prefix += `const ${loc.indexName}: number = 0;\n`;
      outerNames.push(loc.indexName);
    }
    suffix = `}\n` + suffix;
  }
  return { prefix, suffix };
}

function normalizeFsPath(p: string): string {
  const resolved = path.resolve(p).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getModuleDir(): string {
  if (typeof __dirname !== 'undefined') return __dirname;
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
}

function resolveDefaultLibFile(opts: ts.CompilerOptions): string {
  const bundledDir = path.join(getModuleDir(), 'ts-lib');
  const libName = ts.getDefaultLibFileName(opts);
  const bundledPath = path.join(bundledDir, libName);
  if (fs.existsSync(bundledPath)) {
    return bundledPath;
  }
  return ts.getDefaultLibFilePath(opts);
}

export class YaffaLanguageService {
  private readonly projectRoot: string;
  private readonly srcRoot: string;
  private index: WorkspaceIndex;
  private service: ts.LanguageService;
  private fileVersions = new Map<string, number>();
  private virtualFiles = new Map<string, string>();
  private openDiskOverrides = new Map<string, string>();

  constructor(projectRoot: string) {
    this.projectRoot = path.resolve(projectRoot);
    this.srcRoot = path.join(this.projectRoot, 'src');
    this.index = scanWorkspaceIndex(this.srcRoot);
    this.service = this.createLanguageService();
  }

  public refreshIndex(): void {
    this.index = scanWorkspaceIndex(this.srcRoot);
  }

  public updateOpenFile(filePath: string, content: string): void {
    const norm = normalizeFsPath(filePath);
    const prev = this.openDiskOverrides.get(norm);
    if (prev === content) return;
    this.openDiskOverrides.set(norm, content);
    this.bumpVersion(norm);
    if (filePath.endsWith('.ts') && /@(?:Component|Module|Pipe)\b/.test(content)) {
      this.refreshIndex();
    }
  }

  public clearOpenFile(filePath: string): void {
    const norm = normalizeFsPath(filePath);
    this.openDiskOverrides.delete(norm);
    this.virtualFiles.delete(`${norm}.__yaffa_probe.ts`);
    this.virtualFiles.delete(`${norm}.__yaffa_diag.ts`);
    this.bumpVersion(norm);
  }

  public dispose(): void {
    this.service.dispose();
  }

  private bumpVersion(normPath: string): void {
    this.fileVersions.set(normPath, (this.fileVersions.get(normPath) ?? 0) + 1);
  }

  private createLanguageService(): ts.LanguageService {
    const tsconfigPath = path.join(this.projectRoot, 'tsconfig.json');
    let compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      experimentalDecorators: true,
      skipLibCheck: true
    };
    let rootFileNames: string[] = [];

    if (fs.existsSync(tsconfigPath)) {
      const readResult = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
      if (!readResult.error) {
        const parsed = ts.parseJsonConfigFileContent(readResult.config, ts.sys, this.projectRoot);
        compilerOptions = { ...parsed.options, skipLibCheck: true };
        rootFileNames = parsed.fileNames.map(normalizeFsPath);
      }
    }

    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => {
        const all = new Set<string>(rootFileNames);
        for (const f of this.virtualFiles.keys()) all.add(f);
        for (const f of this.openDiskOverrides.keys()) {
          if (f.endsWith('.ts')) all.add(f);
        }
        return Array.from(all);
      },
      getScriptVersion: (fileName) => String(this.fileVersions.get(normalizeFsPath(fileName)) ?? 0),
      getScriptSnapshot: (fileName) => {
        const norm = normalizeFsPath(fileName);
        if (this.virtualFiles.has(norm)) {
          return ts.ScriptSnapshot.fromString(this.virtualFiles.get(norm)!);
        }
        if (this.openDiskOverrides.has(norm)) {
          return ts.ScriptSnapshot.fromString(this.openDiskOverrides.get(norm)!);
        }
        if (fs.existsSync(fileName)) {
          return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, 'utf-8'));
        }
        return undefined;
      },
      getCurrentDirectory: () => this.projectRoot,
      getCompilationSettings: () => compilerOptions,
      getDefaultLibFileName: (opts) => resolveDefaultLibFile(opts),
      fileExists: (fileName) => {
        const norm = normalizeFsPath(fileName);
        return this.virtualFiles.has(norm) || this.openDiskOverrides.has(norm) || ts.sys.fileExists(fileName);
      },
      readFile: (fileName) => {
        const norm = normalizeFsPath(fileName);
        if (this.virtualFiles.has(norm)) return this.virtualFiles.get(norm);
        if (this.openDiskOverrides.has(norm)) return this.openDiskOverrides.get(norm);
        return ts.sys.readFile(fileName);
      },
      readDirectory: ts.sys.readDirectory,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories
    };

    return ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  private getCompanionTsContent(comp: IndexedComponent): string {
    const norm = normalizeFsPath(comp.tsPath);
    if (this.openDiskOverrides.has(norm)) return this.openDiskOverrides.get(norm)!;
    return fs.readFileSync(comp.tsPath, 'utf-8');
  }

  private setVirtualProbe(
    comp: IndexedComponent,
    locals: LoopLocal[],
    rewrittenExpr: string,
    cursorInRewritten: number
  ): { probePath: string; tsOffset: number; tsCodeLen: number } {
    const tsCode = this.getCompanionTsContent(comp);
    const probePath = normalizeFsPath(`${comp.tsPath}.__yaffa_probe.ts`);
    const { prefix, suffix } = buildLocalsPreamble(locals);

    const header = `${tsCode}\nfunction __yaffaIdeProbe(this: ${comp.className}, $event: any) {\n${prefix}`;
    const probeCode = `${header}${rewrittenExpr}\n${suffix}}\n`;
    this.virtualFiles.set(probePath, probeCode);
    this.bumpVersion(probePath);

    return {
      probePath,
      tsOffset: header.length + cursorInRewritten,
      tsCodeLen: tsCode.length
    };
  }

  public getHover(htmlPath: string, htmlText: string, offset: number): YaffaHoverResult | null {
    const comp = findComponentForHtml(this.index, htmlPath);
    const ctx = getTemplateCursorContext(htmlText, offset);

    if (ctx.kind === 'tag-name') {
      const tagLower = ctx.fullName.toLowerCase();
      if (tagLower === 'router-link') {
        return {
          markdown: [
            '```ts',
            'class RouterLink extends HTMLElement',
            '```',
            'Built-in Yaffa navigation link custom element (`<router-link>`). Supports typesafe `to`, `[to]`, `[query]`, `replace`, and `merge-query`, automatically keeping `<a href>` and `.active` state in sync.',
            '**Example**\n```html\n<router-link to="/tasks" [query]="{ filter: \'active\' }">Active Tasks</router-link>\n```'
          ].join('\n\n'),
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'router-outlet') {
        return {
          markdown: [
            '```ts',
            'class RouterOutlet extends HTMLElement',
            '```',
            'Built-in Yaffa router outlet custom element (`<router-outlet>`). Mounts the active matched route component and supports nested child outlets automatically.',
            '**Example**\n```html\n<main>\n  <router-outlet></router-outlet>\n</main>\n```'
          ].join('\n\n'),
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'slot') {
        return {
          markdown: [
            '```html',
            '<slot name="header"></slot>',
            '```',
            'Native Shadow DOM content projection outlet. Omit `name` for default projected children, or set `name="..."` to match `<el slot="...">` children from the parent template.',
            '**Example**\n```html\n<div class="card">\n  <header><slot name="header"></slot></header>\n  <div class="body"><slot></slot></div>\n</div>\n```'
          ].join('\n\n'),
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'modal-dialog') {
        return {
          markdown: '```ts\nclass YaffaModalElement extends HTMLElement\n```\n\nBuilt-in `<modal-dialog>` portal component rendered in `document.body`. Supports `[open]`, `title` / `[title]`, `[closeOnBackdrop]`, and `@close`.',
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'tooltip-overlay') {
        return {
          markdown: '```ts\nclass YaffaTooltipElement extends HTMLElement\n```\n\nBuilt-in `<tooltip-overlay>` portal component rendered in `document.body` on hover/focus. Supports `text` / `[text]`.',
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'error-boundary') {
        return {
          markdown: '```ts\nclass YaffaErrorBoundaryElement extends HTMLElement\n```\n\nBuilt-in `<error-boundary>` catching template and lifecycle errors in its subtree. Supports `fallback`, `<div slot="fallback">`, `@error`, and `reset()`.',
          start: ctx.start,
          end: ctx.end
        };
      }
      if (tagLower === 'suspense-boundary') {
        return {
          markdown: '```ts\nclass YaffaSuspenseElement extends HTMLElement\n```\n\nBuilt-in `<suspense-boundary>` coordinating loading and error states across `[resources]`, `[loading]`, and `[error]`, with `fallback` and `error` slots.',
          start: ctx.start,
          end: ctx.end
        };
      }
      const target = this.index.components.get(tagLower);
      if (!target) return null;
      const lines = [`\`\`\`ts\n@Component({ selector: '${target.selector}' })\nclass ${target.className}\n\`\`\``];
      if (target.jsdoc) lines.push(target.jsdoc);
      if (target.props.length > 0) {
        lines.push('**Inputs (`@Prop`)**: ' + target.props.map(p => `\`[${p.name}]: ${p.typeText}\``).join(', '));
      }
      if (target.models.length > 0) {
        lines.push('**Two-Way Models (`@Model`)**: ' + target.models.map(m => `\`[(${m.name})]: ${m.typeText}\``).join(', '));
      }
      if (target.emits.length > 0) {
        lines.push('**Outputs (`@Emit`)**: ' + target.emits.map(e => `\`@${e.name}\``).join(', '));
      }
      return { markdown: lines.join('\n\n'), start: ctx.start, end: ctx.end };
    }

    if (ctx.kind === 'router-to') {
      const matched = this.index.routes
        .filter(r => !r.isWildcard)
        .find(r => matchesRoute(ctx.value, [r]));
      if (!matched) {
        const available = this.index.routes.filter(r => !r.isWildcard).map(r => `\`${r.pattern}\``).join(', ');
        return {
          markdown: `**Unknown route** \`${ctx.value}\`\n\nAvailable routes: ${available || 'none'}`,
          start: ctx.valueStart,
          end: ctx.valueEnd
        };
      }
      return {
        markdown: `\`\`\`ts\nroute "${matched.pattern}" -> ${matched.target}\n\`\`\`\n\nDefined in \`${matched.sourceModule}\``,
        start: ctx.valueStart,
        end: ctx.valueEnd
      };
    }

    if (ctx.kind === 'attr-name') {
      if (ctx.tagName === 'router-link') {
        const rlAttr = ROUTER_LINK_ATTRS.find(a => a.label === ctx.fullName);
        if (rlAttr) {
          return {
            markdown: `\`\`\`ts\n${rlAttr.label}: ${rlAttr.detail}\n\`\`\`\n\n${rlAttr.documentation ?? ''}`,
            start: ctx.start,
            end: ctx.end
          };
        }
      }
      const directive = YAFFA_DIRECTIVES.find(
        d => d.label === ctx.fullName || (d.label.endsWith('.') && ctx.fullName.startsWith(d.label))
      );
      if (directive) {
        return {
          markdown: `\`\`\`ts\n${directive.label}\n\`\`\`\n\n${directive.documentation ?? ''}`,
          start: ctx.start,
          end: ctx.end
        };
      }
      const target = this.index.components.get(ctx.tagName);
      if (target) {
        const cleanProp = ctx.fullName.replace(/^\[|\(|\]|\)|^@/g, '');
        const prop = target.props.find(p => p.name === cleanProp);
        if (prop) {
          const md = [`\`\`\`ts\n@Prop() ${prop.name}: ${prop.typeText}\n\`\`\``];
          if (prop.jsdoc) md.push(prop.jsdoc);
          return { markdown: md.join('\n\n'), start: ctx.start, end: ctx.end };
        }
        const emit = target.emits.find(e => e.name === cleanProp);
        if (emit) {
          const md = [`\`\`\`ts\n@Emit() ${emit.name}: ${emit.typeText}\n\`\`\``];
          if (emit.jsdoc) md.push(emit.jsdoc);
          return { markdown: md.join('\n\n'), start: ctx.start, end: ctx.end };
        }
        const model = target.models.find(m => m.name === cleanProp);
        if (model) {
          const md = [`\`\`\`ts\n@Model() ${model.name}: ${model.typeText}\n\`\`\``];
          if (model.jsdoc) md.push(model.jsdoc);
          return { markdown: md.join('\n\n'), start: ctx.start, end: ctx.end };
        }
      }
      return null;
    }

    if (ctx.kind === 'pipe-name') {
      const pipe = this.index.pipes.find(p => p.name === ctx.fullName);
      if (!pipe) return null;
      return {
        markdown: `\`\`\`ts\npipe ${pipe.name}\n\`\`\`\n\n${pipe.description}`,
        start: ctx.start,
        end: ctx.end
      };
    }

    if (ctx.kind === 'expression' && comp) {
      const localNames = ctx.locals.flatMap(l => (l.indexName ? [l.name, l.indexName] : [l.name]));
      const rewritten = rewriteExpressionWithOffsets(ctx.expr, localNames);
      const tsCursor = rewritten.mapHtmlToTs(ctx.cursorInExpr);
      const { probePath, tsOffset } = this.setVirtualProbe(comp, ctx.locals, rewritten.code, tsCursor);

      const info = this.service.getQuickInfoAtPosition(probePath, tsOffset);
      if (!info) return null;

      const sig = ts.displayPartsToString(info.displayParts);
      const docs = formatJsDoc(info.documentation, info.tags);
      const md = docs ? `\`\`\`ts\n${sig}\n\`\`\`\n\n${docs}` : `\`\`\`ts\n${sig}\n\`\`\``;
      return { markdown: md };
    }

    return null;
  }

  public getCompletions(htmlPath: string, htmlText: string, offset: number): YaffaCompletionItem[] {
    const comp = findComponentForHtml(this.index, htmlPath);
    const ctx = getTemplateCursorContext(htmlText, offset);

    if (ctx.kind === 'tag-name') {
      const items: YaffaCompletionItem[] = [];
      for (const c of this.index.components.values()) {
        items.push({
          label: c.selector,
          kind: 'component',
          detail: `@Component ${c.className}`,
          documentation: c.jsdoc || undefined
        });
      }
      items.push(
        {
          label: 'router-link',
          kind: 'component',
          detail: 'Built-in Yaffa navigation link',
          documentation: 'Navigates to a registered route with typesafe `to`, `[to]`, `[query]`, `replace`, and `merge-query`.\n\n**Example**\n```html\n<router-link to="/tasks" [query]="{ filter: \'active\' }">Active</router-link>\n```'
        },
        {
          label: 'router-outlet',
          kind: 'component',
          detail: 'Built-in Yaffa route outlet',
          documentation: 'Mounts the active matched route component (supports nested outlets).\n\n**Example**\n```html\n<router-outlet></router-outlet>\n```'
        },
        {
          label: 'slot',
          kind: 'component',
          detail: 'Native Shadow DOM content projection',
          documentation: 'Projects light-DOM children into the component Shadow DOM (default or named `slot`).\n\n**Example**\n```html\n<slot name="header"></slot>\n```'
        },
        {
          label: 'modal-dialog',
          kind: 'component',
          detail: 'Built-in body-portaled modal dialog',
          documentation: 'Renders a modal dialog in `document.body` escaping Shadow DOM.\n\n**Example**\n```html\n<modal-dialog [open]="showModal" title="Confirm" @close="showModal = false">...</modal-dialog>\n```'
        },
        {
          label: 'tooltip-overlay',
          kind: 'component',
          detail: 'Built-in body-portaled tooltip',
          documentation: 'Renders a floating tooltip in `document.body` on hover/focus.\n\n**Example**\n```html\n<tooltip-overlay text="More info"><button>?</button></tooltip-overlay>\n```'
        },
        {
          label: 'error-boundary',
          kind: 'component',
          detail: 'Built-in subtree error boundary',
          documentation: 'Catches mount/update errors from descendant components and renders fallback UI.\n\n**Example**\n```html\n<error-boundary fallback="Failed to load"><widget-el></widget-el></error-boundary>\n```'
        },
        {
          label: 'suspense-boundary',
          kind: 'component',
          detail: 'Built-in async resource boundary',
          documentation: 'Coordinates loading and error slots across one or more `resource()` handles.\n\n**Example**\n```html\n<suspense-boundary [resources]="[res]"><p slot="fallback">Loading...</p></suspense-boundary>\n```'
        }
      );
      return items;
    }

    if (ctx.kind === 'attr-name') {
      const items: YaffaCompletionItem[] = [...YAFFA_DIRECTIVES];
      if (ctx.tagName === 'router-link') {
        items.push(...ROUTER_LINK_ATTRS);
      } else if (ctx.tagName === 'slot') {
        items.push(...SLOT_ATTRS);
      } else if (ctx.tagName === 'modal-dialog') {
        items.push(
          { label: '[open]', kind: 'property', detail: 'boolean', insertText: '[open]="$1"' },
          { label: 'title', kind: 'property', detail: 'string', insertText: 'title="$1"' },
          { label: '[title]', kind: 'property', detail: 'string', insertText: '[title]="$1"' },
          { label: '[closeOnBackdrop]', kind: 'property', detail: 'boolean', insertText: '[closeOnBackdrop]="$1"' },
          { label: '@close', kind: 'event', detail: 'CustomEvent', insertText: '@close="$1"' }
        );
      } else if (ctx.tagName === 'tooltip-overlay') {
        items.push(
          { label: 'text', kind: 'property', detail: 'string', insertText: 'text="$1"' },
          { label: '[text]', kind: 'property', detail: 'string', insertText: '[text]="$1"' }
        );
      } else if (ctx.tagName === 'error-boundary') {
        items.push(
          { label: 'fallback', kind: 'property', detail: 'string', insertText: 'fallback="$1"' },
          { label: '[fallback]', kind: 'property', detail: 'string | ((err: unknown) => string)', insertText: '[fallback]="$1"' },
          { label: '@error', kind: 'event', detail: 'CustomEvent<YaffaErrorEventDetail>', insertText: '@error="$1"' }
        );
      } else if (ctx.tagName === 'suspense-boundary') {
        items.push(
          { label: '[resources]', kind: 'property', detail: 'ResourceState<unknown>[]', insertText: '[resources]="[$1]"' },
          { label: '[loading]', kind: 'property', detail: 'boolean', insertText: '[loading]="$1"' },
          { label: '[error]', kind: 'property', detail: 'unknown', insertText: '[error]="$1"' }
        );
      }
      const target = this.index.components.get(ctx.tagName);
      if (target) {
        for (const p of target.props) {
          items.push({
            label: `[${p.name}]`,
            kind: 'property',
            detail: `@Prop() ${p.typeText}`,
            documentation: p.jsdoc || undefined,
            insertText: `[${p.name}]="$1"`
          });
        }
        for (const e of target.emits) {
          items.push({
            label: `@${e.name}`,
            kind: 'event',
            detail: `@Emit() ${e.typeText}`,
            documentation: e.jsdoc || undefined,
            insertText: `@${e.name}="$1"`
          });
        }
        for (const m of target.models) {
          items.push({
            label: `[(${m.name})]`,
            kind: 'property',
            detail: `@Model() ${m.typeText}`,
            documentation: m.jsdoc || undefined,
            insertText: `[(${m.name})]="$1"`
          });
          items.push({
            label: `[${m.name}]`,
            kind: 'property',
            detail: `@Model() ${m.typeText}`,
            documentation: m.jsdoc || undefined,
            insertText: `[${m.name}]="$1"`
          });
        }
      }
      return items;
    }

    if (ctx.kind === 'router-to') {
      return this.index.routes
        .filter(r => !r.isWildcard)
        .map(r => ({
          label: r.pattern,
          kind: 'route' as const,
          detail: `${r.target} (${r.sourceModule})`,
          documentation: `Registered route in \`${r.sourceModule}\``
        }));
    }

    if (ctx.kind === 'pipe-name') {
      return this.index.pipes.map(p => ({
        label: p.name,
        kind: 'pipe' as const,
        detail: 'Yaffa pipe',
        documentation: p.description
      }));
    }

    if (ctx.kind === 'expression' && comp) {
      const localNames = ctx.locals.flatMap(l => (l.indexName ? [l.name, l.indexName] : [l.name]));
      const beforeCursor = ctx.expr.slice(0, ctx.cursorInExpr);
      const isMemberCompletion = /\.\s*[a-zA-Z0-9_$]*$/.test(beforeCursor);

      let probeExpr: string;
      let tsCursor: number;

      if (isMemberCompletion) {
        const rewritten = rewriteExpressionWithOffsets(ctx.expr, localNames);
        probeExpr = rewritten.code;
        tsCursor = rewritten.mapHtmlToTs(ctx.cursorInExpr);
      } else {
        // Inject `this.` at cursor so TS returns all component members with full types & JSDoc
        const rewritten = rewriteExpressionWithOffsets(ctx.expr, localNames);
        const mappedCursor = rewritten.mapHtmlToTs(ctx.cursorInExpr);
        const wordStartMatch = rewritten.code.slice(0, mappedCursor).match(/(?:this\.)?[a-zA-Z0-9_$]*$/);
        const word = wordStartMatch ? wordStartMatch[0] : '';
        if (word.startsWith('this.')) {
          probeExpr = rewritten.code;
          tsCursor = mappedCursor;
        } else {
          const insertPos = mappedCursor - word.length;
          probeExpr = rewritten.code.slice(0, insertPos) + 'this.' + rewritten.code.slice(insertPos);
          tsCursor = mappedCursor + 5;
        }
      }

      const { probePath, tsOffset } = this.setVirtualProbe(comp, ctx.locals, probeExpr, tsCursor);
      const completions = this.service.getCompletionsAtPosition(probePath, tsOffset, {});
      const results: YaffaCompletionItem[] = [];
      const seen = new Set<string>();

      // Include *for loop local variables at root expression position
      if (!isMemberCompletion) {
        for (const loc of ctx.locals) {
          if (!seen.has(loc.name)) {
            seen.add(loc.name);
            results.push({
              label: loc.name,
              kind: 'variable',
              detail: `local *for variable from ${loc.listExpr}`
            });
          }
          if (loc.indexName && !seen.has(loc.indexName)) {
            seen.add(loc.indexName);
            results.push({
              label: loc.indexName,
              kind: 'variable',
              detail: 'number (*for index)'
            });
          }
        }
      }

      if (completions) {
        for (const entry of completions.entries) {
          if (entry.name.startsWith('__') || seen.has(entry.name)) continue;
          seen.add(entry.name);
          const details = this.service.getCompletionEntryDetails(
            probePath,
            tsOffset,
            entry.name,
            undefined,
            entry.source,
            undefined,
            entry.data
          );
          const detail = details ? ts.displayPartsToString(details.displayParts) : undefined;
          const documentation = details ? formatJsDoc(details.documentation, details.tags) : undefined;
          const isMethod =
            entry.kind === ts.ScriptElementKind.memberFunctionElement ||
            entry.kind === ts.ScriptElementKind.functionElement;
          results.push({
            label: entry.name,
            kind: isMethod ? 'method' : 'property',
            detail,
            documentation: documentation || undefined
          });
        }
      }

      return results;
    }

    return [];
  }

  public getDefinition(htmlPath: string, htmlText: string, offset: number): YaffaDefinitionLocation | null {
    const comp = findComponentForHtml(this.index, htmlPath);
    const ctx = getTemplateCursorContext(htmlText, offset);

    if (ctx.kind === 'tag-name') {
      const target = this.index.components.get(ctx.fullName.toLowerCase());
      if (target) {
        return { filePath: target.tsPath, start: target.classStart, length: target.className.length };
      }
      return null;
    }

    if (ctx.kind === 'router-to') {
      const matched = this.index.routes
        .filter(r => !r.isWildcard)
        .find(r => matchesRoute(ctx.value, [r]));
      if (matched) {
        for (const c of this.index.components.values()) {
          if (c.className === matched.target) {
            return { filePath: c.tsPath, start: c.classStart, length: c.className.length };
          }
        }
      }
      return null;
    }

    if (ctx.kind === 'attr-name') {
      const target = this.index.components.get(ctx.tagName);
      if (target) {
        const cleanProp = ctx.fullName.replace(/^\[|\(|\]|\)|^@/g, '');
        const member =
          target.props.find(p => p.name === cleanProp) ??
          target.emits.find(e => e.name === cleanProp) ??
          target.models.find(m => m.name === cleanProp);
        if (member) {
          return { filePath: target.tsPath, start: member.start, length: member.name.length };
        }
      }
      return null;
    }

    if (ctx.kind === 'pipe-name') {
      const pipe = this.index.pipes.find(p => p.name === ctx.fullName);
      if (pipe?.tsPath && pipe.start !== undefined) {
        return { filePath: pipe.tsPath, start: pipe.start, length: pipe.name.length };
      }
      return null;
    }

    if (ctx.kind === 'expression' && comp) {
      const localNames = ctx.locals.flatMap(l => (l.indexName ? [l.name, l.indexName] : [l.name]));
      const rewritten = rewriteExpressionWithOffsets(ctx.expr, localNames);
      const tsCursor = rewritten.mapHtmlToTs(ctx.cursorInExpr);
      const { probePath, tsOffset, tsCodeLen } = this.setVirtualProbe(comp, ctx.locals, rewritten.code, tsCursor);

      const defs = this.service.getDefinitionAtPosition(probePath, tsOffset);
      if (!defs || defs.length === 0) return null;

      const first = defs[0];
      const defNorm = normalizeFsPath(first.fileName);
      if (defNorm === probePath) {
        if (first.textSpan.start < tsCodeLen) {
          return {
            filePath: comp.tsPath,
            start: first.textSpan.start,
            length: first.textSpan.length
          };
        }
        return null;
      }

      return {
        filePath: first.fileName,
        start: first.textSpan.start,
        length: first.textSpan.length
      };
    }

    return null;
  }

  public getDiagnostics(htmlPath: string, htmlText: string): YaffaDiagnostic[] {
    const diagnostics: YaffaDiagnostic[] = [];
    const comp = findComponentForHtml(this.index, htmlPath);
    const { expressions, tags } = extractTemplateSpans(htmlText);
    const concreteRoutes = this.index.routes.filter(r => !r.isWildcard);

    // 1. Validate custom tags & static <router-link to>
    for (const tag of tags) {
      if (tag.tagName === 'router-link' && tag.staticTo && concreteRoutes.length > 0) {
        if (!matchesRoute(tag.staticTo.value, concreteRoutes)) {
          const available = concreteRoutes.map(r => r.pattern).join(', ');
          diagnostics.push({
            start: tag.staticTo.start,
            length: Math.max(1, tag.staticTo.end - tag.staticTo.start),
            message: `Invalid route "${tag.staticTo.value}". Available routes: ${available}`,
            severity: 'error'
          });
        }
      }

      if (tag.tagName.includes('-') && !BUILTIN_TAGS.has(tag.tagName)) {
        const matched = this.index.components.get(tag.tagName);
        if (!matched) {
          diagnostics.push({
            start: tag.tagStart,
            length: tag.tagEnd - tag.tagStart,
            message: `Unknown element <${tag.tagName}>: no @Component({ selector: '${tag.tagName}' }) found.`,
            severity: 'error'
          });
        } else if (this.index.declaredComponents.size > 0 && !this.index.declaredComponents.has(matched.className)) {
          diagnostics.push({
            start: tag.tagStart,
            length: tag.tagEnd - tag.tagStart,
            message: `Undeclared component <${tag.tagName}> (${matched.className}) is not listed in any @Module({ declarations: [...] }).`,
            severity: 'warning'
          });
        }
      }
    }

    // 2. TypeScript diagnostics on template expressions
    if (comp && expressions.length > 0) {
      const tsCode = this.getCompanionTsContent(comp);
      const checkPath = normalizeFsPath(`${comp.tsPath}.__yaffa_diag.ts`);

      let body = `${tsCode}\nfunction __yaffaDiagCheck(this: ${comp.className}, $event: any) {\n`;
      const mappings: Array<{
        tsStart: number;
        tsEnd: number;
        htmlStart: number;
        rewritten: ReturnType<typeof rewriteExpressionWithOffsets>;
      }> = [];

      for (const span of expressions) {
        const localNames = span.locals.flatMap(l => (l.indexName ? [l.name, l.indexName] : [l.name]));
        const { prefix, suffix } = buildLocalsPreamble(span.locals);
        const rewritten = rewriteExpressionWithOffsets(span.expr, localNames);
        const isMultiStatement = span.expr.includes(';') && !/^\s*(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>/.test(span.expr);
        body += isMultiStatement ? `{\n${prefix}` : `{\n${prefix}void (`;
        const tsStart = body.length;
        body += rewritten.code;
        const tsEnd = body.length;
        body += isMultiStatement ? `;\n${suffix}}\n` : `);\n${suffix}}\n`;
        mappings.push({ tsStart, tsEnd, htmlStart: span.start, rewritten });
      }
      body += `}\n`;

      this.virtualFiles.set(checkPath, body);
      this.bumpVersion(checkPath);

      const allDiags = [
        ...this.service.getSyntacticDiagnostics(checkPath),
        ...this.service.getSemanticDiagnostics(checkPath)
      ];
      for (const d of allDiags) {
        if (d.start === undefined) continue;
        if (d.code === 2307 || d.code === 1219) continue;
        const mapping = mappings.find(m => d.start! >= m.tsStart && d.start! <= m.tsEnd);
        if (!mapping) continue;

        const relTs = d.start - mapping.tsStart;
        const relHtml = mapping.rewritten.mapTsToHtml(relTs);
        diagnostics.push({
          start: mapping.htmlStart + relHtml,
          length: Math.max(1, d.length ?? 1),
          message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
          severity: 'error'
        });
      }
    }

    return diagnostics;
  }
}
