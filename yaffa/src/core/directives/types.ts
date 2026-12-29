/**
 * Lifecycle interface for class-based `@Directive()` behaviors.
 */
export interface DirectiveInstance<T = unknown> {
  onMount?(el: HTMLElement, value: T): void | (() => void);
  onUpdate?(el: HTMLElement, value: T): void;
  onUnmount?(el: HTMLElement): void;
}

/**
 * Functional directive signature returning an optional cleanup or update/unmount hooks.
 */
export type DirectiveFn<T = unknown> = (
  el: HTMLElement,
  value: T
) => void | (() => void) | { update?: (next: T) => void; unmount?: () => void };

export type DirectiveConstructor<T = unknown> = new () => DirectiveInstance<T>;

export interface DirectiveMetadata {
  /** Directive name used in templates as `use:<name>="expr"`. */
  name: string;
}

export interface ActiveDirectiveHandle {
  update: (nextValue: unknown) => void;
  destroy: () => void;
}
