export { transformComponentClass } from './class-transformer';
export { compileExpression, compileStatements } from './expression-compiler';
export { parseTemplateHTML, findInterpolationEnd } from './html-parser';
export { scanProjectRegistry } from './scan-project-registry';
export {
  scanProjectRoutes,
  syncRouteTypesFile,
  matchesRegisteredRoute,
  routePatternToTsType,
  buildRouteUnionType
} from './scan-project-routes';
export type { ScannedRoute } from './scan-project-routes';
export { validateTemplateTags } from './tag-validator';
export { compileTemplate } from './template-compiler';
export { typeCheckTemplate, typeCheckSourceFile, loadProjectDeclarationFiles, invalidateTypecheckCache } from './typecheck';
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
