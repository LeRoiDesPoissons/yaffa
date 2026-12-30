type Selector<S, R> = (state: S) => R;

/**
 * Creates a memoized derived selector (Reselect / NgRx style).
 * Only recomputes `combiner` when one of the input selectors returns a new reference (`Object.is`).
 */
export function createSelector<S, R1, Out>(
  s1: Selector<S, R1>,
  combiner: (r1: R1) => Out
): Selector<S, Out>;
export function createSelector<S, R1, R2, Out>(
  s1: Selector<S, R1>,
  s2: Selector<S, R2>,
  combiner: (r1: R1, r2: R2) => Out
): Selector<S, Out>;
export function createSelector<S, R1, R2, R3, Out>(
  s1: Selector<S, R1>,
  s2: Selector<S, R2>,
  s3: Selector<S, R3>,
  combiner: (r1: R1, r2: R2, r3: R3) => Out
): Selector<S, Out>;
export function createSelector<S, R1, R2, R3, R4, Out>(
  s1: Selector<S, R1>,
  s2: Selector<S, R2>,
  s3: Selector<S, R3>,
  s4: Selector<S, R4>,
  combiner: (r1: R1, r2: R2, r3: R3, r4: R4) => Out
): Selector<S, Out>;
export function createSelector<S, Out>(
  ...args: [...Selector<S, any>[], (...results: any[]) => Out]
): Selector<S, Out> {
  const combiner = args[args.length - 1] as (...results: any[]) => Out;
  const inputSelectors = args.slice(0, -1) as Selector<S, any>[];

  let lastArgs: any[] | null = null;
  let lastResult: Out;

  return (state: S): Out => {
    const nextArgs = inputSelectors.map(sel => sel(state));
    if (
      lastArgs !== null &&
      nextArgs.length === lastArgs.length &&
      nextArgs.every((v, i) => Object.is(v, lastArgs![i]))
    ) {
      return lastResult;
    }
    lastArgs = nextArgs;
    lastResult = combiner(...nextArgs);
    return lastResult;
  };
}
