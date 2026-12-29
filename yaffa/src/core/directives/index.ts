import './built-in-directives';
export { Directive } from './directive.decorator';
export { directiveRegistry, registerDirective } from './directive-registry';
export type {
  DirectiveInstance,
  DirectiveFn,
  DirectiveConstructor,
  DirectiveMetadata,
  ActiveDirectiveHandle
} from './types';
export type { IntersectionDirectiveConfig } from './built-in-directives';
