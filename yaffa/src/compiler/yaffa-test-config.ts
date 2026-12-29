/**
 * Returns the recommended Vitest configuration (`happy-dom` environment and inlined `@leroidespoissons/yaffa` deps) for testing Yaffa components.
 */
export function yaffaTestConfig() {
  return {
    environment: 'happy-dom' as const,
    server: {
      deps: {
        inline: ['@leroidespoissons/yaffa']
      }
    }
  };
}
