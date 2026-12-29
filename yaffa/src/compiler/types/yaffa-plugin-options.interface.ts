/**
 * Options for {@link YaffaPlugin}.
 */
export interface YaffaPluginOptions {
  /**
   * Enables `ts-morph` template typechecking during Vite builds (defaults to `true`).
   * @example `YaffaPlugin({ typecheck: false })`
   */
  typecheck?: boolean;
}
