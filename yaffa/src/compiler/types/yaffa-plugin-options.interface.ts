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
  /**
   * Local file path or HTTP(S) URL to an OpenAPI 3.x JSON schema.
   * When set, `YaffaPlugin` validates the schema and regenerates `src/yaffa-api.d.ts`
   * automatically before every production build (`vite build`).
   */
  apiSchema?: string;
  /**
   * Also validate `apiSchema` and regenerate `src/yaffa-api.d.ts` when starting `vite dev`
   * (defaults to `false`).
   */
  syncApiOnDev?: boolean;
}
