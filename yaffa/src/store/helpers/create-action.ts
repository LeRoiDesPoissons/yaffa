import type { Action } from '../types';

export interface PayloadAction<P, T extends string = string> extends Action<T> {
  payload: P;
}

export interface ActionCreatorWithoutPayload<T extends string = string> {
  (): Action<T>;
  readonly type: T;
  match(action: Action): action is Action<T>;
}

export interface ActionCreatorWithPayload<P, T extends string = string> {
  (payload: P): PayloadAction<P, T>;
  readonly type: T;
  match(action: Action): action is PayloadAction<P, T>;
}

/**
 * Creates a typed, reusable action creator (NgRx / Redux Toolkit style).
 *
 * @example
 * const SetFilterAction = createAction<'all' | 'done'>('tasks/setFilter');
 * store.dispatch(SetFilterAction('all'));
 * // In reducer: if (SetFilterAction.match(action)) { ... } or case SetFilterAction.type:
 */
export function createAction<P = void, T extends string = string>(
  type: T
): [P] extends [void] ? ActionCreatorWithoutPayload<T> : ActionCreatorWithPayload<P, T> {
  const creator = ((payload?: P) =>
    payload === undefined ? { type } : { type, payload }) as ActionCreatorWithPayload<P, T> &
    ActionCreatorWithoutPayload<T>;

  Object.defineProperty(creator, 'type', { value: type, enumerable: true });
  creator.match = ((action: Action) => action?.type === type) as typeof creator.match;

  return creator as [P] extends [void]
    ? ActionCreatorWithoutPayload<T>
    : ActionCreatorWithPayload<P, T>;
}
