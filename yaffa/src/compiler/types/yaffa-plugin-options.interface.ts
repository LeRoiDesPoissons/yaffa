/**
 * Options for {@link YaffaPlugin}.
 */
export interface YaffaPluginOptions {
  /**
   * Enables `ts-morph` template typechecking during Vite builds (defaults to `true`).
   * @example `YaffaPlugin({ typecheck: false })`
   */
  typecheck?: boolean;
  /**
   * Enables deterministic chunk splitting (`yaffa-runtime`, `vendor`, content-hashed filenames)
   * during production builds (defaults to `true`).
   */
  optimizeBundle?: boolean;
  /**
   * Emits `yaffa-manifest.json` with deterministic SHA-256 integrity checksums and chunk sizes
   * during production builds (defaults to `true`).
   */
  manifest?: boolean;
}
