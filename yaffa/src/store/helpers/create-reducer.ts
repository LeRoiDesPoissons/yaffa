import type { Action, Reducer } from '../types';
import type { ActionCreatorWithPayload, ActionCreatorWithoutPayload, PayloadAction } from './create-action';

export interface OnHandler<S> {
  <P, T extends string>(
    actionCreator: ActionCreatorWithPayload<P, T>,
    handler: (state: S, action: PayloadAction<P, T>) => S
  ): void;
  <T extends string>(
    actionCreator: ActionCreatorWithoutPayload<T>,
    handler: (state: S, action: Action<T>) => S
  ): void;
  <A extends Action = Action>(
    actionCreator: string | { type: string; match?: (action: Action) => action is A },
    handler: (state: S, action: A) => S
  ): void;
}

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

  const on = ((actionCreator: string | { type: string }, handler: (state: S, action: any) => S) => {
    const type = typeof actionCreator === 'string' ? actionCreator : actionCreator.type;
    handlers.set(type, handler);
  }) as OnHandler<S>;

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
