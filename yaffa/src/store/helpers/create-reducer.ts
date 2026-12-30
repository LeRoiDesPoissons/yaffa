import type { Action, Reducer } from '../types';
import type { ActionCreatorWithPayload, ActionCreatorWithoutPayload } from './create-action';

type ActionMatcher<A extends Action> =
  | string
  | ActionCreatorWithPayload<any, any>
  | ActionCreatorWithoutPayload<any>
  | { type: string; match?: (action: Action) => action is A };

export type OnHandler<S> = <A extends Action>(
  actionCreator: ActionMatcher<A>,
  handler: (state: S, action: A) => S
) => void;

/**
 * Creates a clean reducer without `switch`/`if` boilerplate (NgRx / Redux Toolkit style).
 *
 * @example
 * const reducer = createReducer(initialState, on => {
 *   on(SetFilterAction, (state, action) => ({ ...state, filter: action.payload }));
 *   on(ResetAction, () => initialState);
 * });
 */
export function createReducer<S, A extends Action = Action>(
  initialState: S,
  builder: (on: OnHandler<S>) => void
): Reducer<S, A> {
  const handlers = new Map<string, (state: S, action: any) => S>();

  const on: OnHandler<S> = (actionCreator, handler) => {
    const type = typeof actionCreator === 'string' ? actionCreator : actionCreator.type;
    handlers.set(type, handler);
  };

  builder(on);

  return (state: S = initialState, action: A): S => {
    const handler = handlers.get(action.type);
    return handler ? handler(state, action) : state;
  };
}

/**
 * Combines multiple slice reducers into a single root reducer.
 * Returns the exact same root state reference if no slice changed.
 */
export function combineReducers<
  S extends Record<string, any>,
  A extends Action = Action
>(reducers: { [K in keyof S]: Reducer<S[K], A> }): Reducer<S, A> {
  const keys = Object.keys(reducers) as Array<keyof S>;
  return (state: S, action: A): S => {
    let hasChanged = false;
    const nextState = {} as S;
    for (const key of keys) {
      const prevSlice = state[key];
      const nextSlice = reducers[key](prevSlice, action);
      nextState[key] = nextSlice;
      if (!Object.is(nextSlice, prevSlice)) {
        hasChanged = true;
      }
    }
    return hasChanged ? nextState : state;
  };
}
