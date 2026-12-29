import { Middleware } from "../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const effectActionMiddleware: Middleware<any, any> =
  ({ dispatch, getState }) =>
  next =>
  action => {
    if (typeof action === 'function') {
      return (action as (d: typeof dispatch, g: typeof getState) => unknown)(
        dispatch,
        getState
      );
    }
    return next(action);
  };
