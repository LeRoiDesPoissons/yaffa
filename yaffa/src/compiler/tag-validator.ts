import { parseTemplateHTML } from './html-parser';
import { matchesRegisteredRoute } from './scan-project-routes';
import { ParsedNode, ProjectRegistry } from './types';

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

export function validateTemplateTags(
  htmlFilePath: string,
  htmlContent: string,
  registry: ProjectRegistry
): string[] {
  const errors: string[] = [];
  const nodes = parseTemplateHTML(htmlContent);

  const concreteRoutes = (registry.routes || []).filter(r => !r.isWildcard);

  function checkNode(node: ParsedNode) {
    if (node.type !== 'element') return;

    const tag = node.tagName;
    const loc = node.line !== undefined ? `:${node.line}:${node.column ?? 1}` : '';

    if (tag === 'router-link' && concreteRoutes.length > 0) {
      const staticTo = node.attributes.get('to');
      if (staticTo !== undefined && !matchesRegisteredRoute(staticTo, concreteRoutes)) {
        const available = Array.from(new Set(concreteRoutes.map(r => r.pattern))).join(', ');
        errors.push(
          `[Invalid Route] <router-link to="${staticTo}"> in ${htmlFilePath}${loc} does not match any registered route. Available routes: ${available}`
        );
      }
    }

    if (tag === 'suspense') {
      errors.push(
        `[Invalid Element] <suspense> in ${htmlFilePath}${loc} is not a valid custom element. Did you mean "<suspense-boundary>"?`
      );
    }

    if (tag.includes('-') && !BUILTIN_TAGS.has(tag)) {
      const compClass = registry.selectorToComponent.get(tag);

      if (!compClass) {
        errors.push(
          `[Unknown Element] <${tag}> in ${htmlFilePath}${loc} does not match any @Component({ selector: '${tag}' }).`
        );
      } else if (!registry.declaredComponents.has(compClass)) {
        errors.push(
          `[Undeclared Component] <${tag}> (${compClass}) is used in ${htmlFilePath}${loc}, but ${compClass} is not listed in any @Module({ declarations: [...] }).`
        );
      }
    }

    node.children.forEach(checkNode);
  }

  nodes.forEach(checkNode);
  return errors;
}
