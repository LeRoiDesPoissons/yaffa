import fs from 'node:fs';
import path from 'node:path';
import { Plugin } from 'vite';
import { transformComponentClass } from './class-transformer';
import { compileTemplate } from './template-compiler';
import { invalidateTypecheckCache, loadProjectDeclarationFiles, typeCheckTemplate } from './typecheck';
import { validateTemplateTags } from './tag-validator';
import { scanProjectRegistry } from './scan-project-registry';
import { syncRouteTypesFile } from './scan-project-routes';
import { buildYaffaManifest, yaffaManualChunks } from './bundle-optimizer';
import { generateApiTypesFromOpenApi, OpenApiDocument } from '../http/schema/openapi-schema';
import { ProjectRegistry, YaffaPluginOptions, YaffaVitePlugin } from './types';

function normalizeAssetKey(filePath: string): string {
  const resolved = path.resolve(filePath).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function collectDtsFiles(srcRoot: string): string[] {
  if (!fs.existsSync(srcRoot)) return [];
  const results: string[] = [];
  const stack = [srcRoot];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
        results.push(full);
      }
    }
  }
  return results;
}

function detectSchemaUrlFromModules(srcRoot: string): string | null {
  if (!fs.existsSync(srcRoot)) return null;
  const stack = [srcRoot];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') stack.push(full);
      } else if (entry.name.endsWith('.module.ts')) {
        const content = fs.readFileSync(full, 'utf-8');
        if (/(?:HttpModule|WebSocketModule)\.forRoot\s*\(/.test(content)) {
          const match = content.match(/\bschemaUrl\s*:\s*['"`]([^'"`]+)['"`]/);
          if (match?.[1]) return match[1];
        }
      }
    }
  }
  return null;
}

/**
 * Vite plugin that compiles Yaffa `@Component()` templates and styles into direct Shadow DOM instructions,
 * injects `@Injectable()` constructor metadata, validates custom element tags, and enables HMR.
 *
 * @param options Plugin options (e.g. `{ typecheck: false }` to disable `ts-morph` template typechecking).
 */
export function YaffaPlugin(options: YaffaPluginOptions = {}): YaffaVitePlugin {
  const enableTypecheck = options.typecheck ?? true;
  const optimizeBundle = options.optimizeBundle ?? true;
  const emitManifest = options.manifest ?? true;
  let cachedRegistry: ProjectRegistry | null = null;
  let projectRoot = process.cwd();
  let isBuildCommand = true;
  const assetToComponent = new Map<string, Set<string>>();

  function getRegistry(): ProjectRegistry {
    if (!cachedRegistry) {
      const srcRoot = path.resolve(projectRoot, 'src');
      cachedRegistry = scanProjectRegistry(srcRoot);
      syncRouteTypesFile(srcRoot, cachedRegistry.routes);
      if (enableTypecheck) {
        loadProjectDeclarationFiles(collectDtsFiles(srcRoot));
      }
    }
    return cachedRegistry;
  }

  const plugin: Plugin = {
    name: 'vite-plugin-yaffa',
    enforce: 'pre',

    config() {
      if (!optimizeBundle) return;
      return {
        build: {
          rollupOptions: {
            output: {
              entryFileNames: 'assets/[name]-[hash].js',
              chunkFileNames: 'assets/[name]-[hash].js',
              assetFileNames: 'assets/[name]-[hash][extname]',
              manualChunks: yaffaManualChunks
            }
          }
        }
      };
    },

    generateBundle(_outputOptions, bundle) {
      if (!emitManifest) return;
      const manifest = buildYaffaManifest(
        bundle as Parameters<typeof buildYaffaManifest>[0]
      );
      this.emitFile({
        type: 'asset',
        fileName: 'yaffa-manifest.json',
        source: JSON.stringify(manifest, null, 2) + '\n'
      });
    },

    configResolved(config) {
      projectRoot = config.root || process.cwd();
      isBuildCommand = config.command === 'build';
    },

    async buildStart() {
      cachedRegistry = null;
      getRegistry();

      const explicitSchema = options.apiSchema;
      const detectedSchema = explicitSchema
        ? null
        : detectSchemaUrlFromModules(path.resolve(projectRoot, 'src'));
      const schemaSource = explicitSchema ?? detectedSchema;

      if (schemaSource && (isBuildCommand || options.syncApiOnDev)) {
        const src = schemaSource;
        let doc: OpenApiDocument | null = null;
        if (/^https?:\/\//i.test(src)) {
          const timeoutSignal =
            typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
              ? AbortSignal.timeout(15_000)
              : undefined;
          try {
            const res = await fetch(src, { headers: { Accept: 'application/json' }, signal: timeoutSignal });
            if (!res.ok) {
              if (explicitSchema) {
                throw new Error(`[yaffa] Failed to fetch OpenAPI schema from ${src}: HTTP ${res.status}`);
              }
            } else {
              doc = (await res.json()) as OpenApiDocument;
            }
          } catch (err) {
            if (explicitSchema) throw err;
          }
        } else if (!explicitSchema && src.startsWith('/')) {
          // Root-relative schemaUrl in HttpModule.forRoot({ schemaUrl: '/api/openapi.json' })
          // is a runtime browser endpoint, not a local filesystem path.
          doc = null;
        } else {
          const abs = path.resolve(projectRoot, src);
          if (!fs.existsSync(abs)) {
            throw new Error(`[yaffa] OpenAPI schema file not found: ${abs}`);
          }
          doc = JSON.parse(fs.readFileSync(abs, 'utf-8')) as OpenApiDocument;
        }

        if (doc) {
          if (typeof doc.openapi !== 'string' || typeof doc.paths !== 'object' || doc.paths === null) {
            throw new Error(`[yaffa] Invalid OpenAPI 3.x schema at ${src}: expected "openapi" string and "paths" object.`);
          }

          const outPath = path.resolve(projectRoot, 'src', 'yaffa-api.d.ts');
          const dts = generateApiTypesFromOpenApi(doc);
          if (!fs.existsSync(outPath) || fs.readFileSync(outPath, 'utf-8') !== dts) {
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, dts, 'utf-8');
          }
          if (enableTypecheck) {
            loadProjectDeclarationFiles([outPath]);
          }
        }
      }
    },

    handleHotUpdate({ file, server }) {
      const normalized = normalizeAssetKey(file);
      if (file.endsWith('.ts') && !file.endsWith('yaffa-routes.d.ts')) {
        cachedRegistry = null;
        invalidateTypecheckCache(file);
        if (file.endsWith('.module.ts')) {
          getRegistry();
        }
      }

      const owners = assetToComponent.get(normalized);
      if (owners && owners.size > 0) {
        const mods = [];
        for (const tsFile of owners) {
          const mod = server.moduleGraph.getModuleById(tsFile);
          if (mod) {
            server.moduleGraph.invalidateModule(mod);
            mods.push(mod);
          }
        }
        if (mods.length > 0) return mods;
      }

      if (/\.(html|scss|css|sass|less)$/.test(file)) {
        const tsFile = file.replace(/\.(html|scss|css|sass|less)$/, '.ts');
        const modSet = server.moduleGraph.getModulesByFile(tsFile);
        if (modSet && modSet.size > 0) {
          const mods = Array.from(modSet);
          mods.forEach(m => server.moduleGraph.invalidateModule(m));
          return mods;
        }
      }
    },

    transform(code, id) {
      const qIdx = id.indexOf('?');
      const cleanId = qIdx === -1 ? id : id.slice(0, qIdx);
      const query = qIdx === -1 ? '' : id.slice(qIdx + 1);
      if (query.includes('raw') || query.includes('url')) return null;
      if (!cleanId.endsWith('.ts') || cleanId.endsWith('.d.ts')) return null;

      const transformed = transformComponentClass(code, cleanId);
      if (!transformed.isComponent && !transformed.hasInjectable) return null;

      if (!transformed.isComponent) {
        const rawMap = transformed.map as { mappings: string; version: number; names: string[]; sources: string[] } | null;
        const shiftedMap = rawMap && typeof rawMap.mappings === 'string'
          ? { ...rawMap, mappings: `;${rawMap.mappings}` }
          : null;
        return {
          code: `import { Injector as __Injector } from '@leroidespoissons/yaffa/core';\n${transformed.code}`,
          map: shiftedMap
        };
      }

      const { meta, className } = transformed;
      if (!meta.selector || !meta.templateUrl) return null;

      const htmlPath = path.resolve(path.dirname(cleanId), meta.templateUrl);
      const normHtml = normalizeAssetKey(htmlPath);
      this.addWatchFile(htmlPath);
      if (!assetToComponent.has(normHtml)) assetToComponent.set(normHtml, new Set());
      assetToComponent.get(normHtml)!.add(cleanId);

      if (meta.styleUrl) {
        const stylePath = path.resolve(path.dirname(cleanId), meta.styleUrl);
        const normStyle = normalizeAssetKey(stylePath);
        this.addWatchFile(stylePath);
        if (!assetToComponent.has(normStyle)) assetToComponent.set(normStyle, new Set());
        assetToComponent.get(normStyle)!.add(cleanId);
      }

      if (!fs.existsSync(htmlPath)) {
        this.error(`[yaffa] Template file not found: ${htmlPath} (referenced by ${cleanId})`);
      }
      const htmlContent = fs.readFileSync(htmlPath, 'utf-8');
      const registry = getRegistry();

      if (enableTypecheck) {
        const typeErrors = typeCheckTemplate(cleanId, code, className, htmlContent, registry.routes, htmlPath);
        if (typeErrors.length > 0) {
          this.error(typeErrors.join('\n'));
        }
      }

      const tagErrors = validateTemplateTags(htmlPath, htmlContent, registry);
      if (tagErrors.length > 0) {
        this.error(tagErrors.join('\n'));
      }

      const { mountCode, updateCode } = compileTemplate(htmlContent);
      const styleImport = meta.styleUrl
        ? `import __styles from ${JSON.stringify(`${meta.styleUrl}?inline`)};`
        : `const __styles = '';`;
      const selectorLiteral = JSON.stringify(meta.selector);

      const finalCode = `
        import { BaseComponent as __YaffaBaseComponent, __hmrUpdate, __reconcileList, Injector as __Injector, pipeRegistry as __pipeRegistry } from '@leroidespoissons/yaffa/core';
        const __pipe = (name: string, val: unknown, ...args: unknown[]) => __pipeRegistry.transform(name, val, ...args);
        ${styleImport}
        ${transformed.code}

        const __sheet = typeof CSSStyleSheet !== 'undefined' && __styles
          ? (() => { try { const s = new CSSStyleSheet(); s.replaceSync(__styles); return s; } catch { return null; } })()
          : null;

        function __mountFn() {
          const ctx = this.__proxy;
          this._nodes = {};
          if (__styles) {
            if (__sheet && 'adoptedStyleSheets' in this.__root) {
              const existing = Array.from(this.__root.adoptedStyleSheets || []).filter(s => s !== this.__componentSheet);
              if (!existing.includes(__sheet)) {
                this.__root.adoptedStyleSheets = [...existing, __sheet];
              } else {
                this.__root.adoptedStyleSheets = existing;
              }
              this.__componentSheet = __sheet;
            } else {
              const styleEl = document.createElement('style');
              styleEl.textContent = __styles;
              this.__root.appendChild(styleEl);
            }
          }
          ${mountCode}
        }

        function __updateFn() {
          const ctx = this.__proxy;
          ${updateCode}
        }

        ${className}.__selector = ${selectorLiteral};
        ${className}.prototype.__mount = __mountFn;
        ${className}.prototype.__update = __updateFn;

        export const __yaffaHmr = { mount: __mountFn, update: __updateFn };

        if (typeof customElements !== 'undefined' && !customElements.get(${selectorLiteral})) {
          customElements.define(${selectorLiteral}, ${className});
        }

        if (import.meta.hot) {
          import.meta.hot.accept((newMod) => {
            if (newMod?.__yaffaHmr) {
              __hmrUpdate(${selectorLiteral}, newMod.__yaffaHmr.mount, newMod.__yaffaHmr.update);
            }
          });
        }
      `;

      return { code: finalCode, map: null };
    }
  };

  return plugin;
}
