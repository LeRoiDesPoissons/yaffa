export { transformComponentClass } from './class-transformer';
export { compileExpression } from './expression-compiler';
export { parseTemplateHTML } from './html-parser';
export { scanProjectRegistry } from './scan-project-registry';
export { validateTemplateTags } from './tag-validator';
export { compileTemplate } from './template-compiler';
export { typeCheckTemplate } from './typecheck';
export { YaffaPlugin } from './vite-plugin';
export { yaffaTestConfig } from './yaffa-test-config';
export type {
  ComponentMeta,
  TransformResult,
  ParsedText,
  ParsedElement,
  ParsedNode,
  ProjectRegistry,
  YaffaVitePlugin,
  YaffaPluginOptions
} from './types';
