declare global {
  /**
   * Global route registry interface for compile-time typesafe routing.
   *
   * Automatically augmented in `src/yaffa-routes.d.ts` by `YaffaPlugin()`, `yaffa check`, and `yaffa routes`.
   *
   * @example
   * ```ts
   * declare global {
   *   interface YaffaRouteRegistry {
   *     routes: '/' | '/tasks' | `/tasks/${string}`;
   *   }
   * }
   * ```
   */
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface YaffaRouteRegistry {}
}

/**
 * Converts a route pattern string such as `'/tasks/:id'` into a template literal type `` `/tasks/${string}` ``.
 */
export type RoutePatternToPath<P extends string> =
  P extends `${infer Head}/:${infer _Param}/${infer Tail}`
    ? `${Head}/${string}/${RoutePatternToPath<Tail>}`
    : P extends `${infer Head}/:${infer _Param}`
    ? `${Head}/${string}`
    : P extends `:${infer _Param}/${infer Tail}`
    ? `${string}/${RoutePatternToPath<Tail>}`
    : P extends `:${infer _Param}`
    ? `${string}`
    : P;

/**
 * Union of all valid route paths registered in {@link YaffaRouteRegistry} (with optional `?query` and `#hash` suffixes).
 * Falls back to `string` when no routes are augmented in {@link YaffaRouteRegistry}.
 */
export type RegisteredRoutePath = YaffaRouteRegistry extends { routes: infer R extends string }
  ? R | `${R}?${string}` | `${R}#${string}`
  : string;
