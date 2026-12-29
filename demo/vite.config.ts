/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';

export default defineConfig({
  plugins: [YaffaPlugin({ typecheck: true })],
  optimizeDeps: {
    exclude: ['@leroidespoissons/yaffa']
  },
  server: {
    proxy: {
      '/api': {
        target: ['https://', 'jsonplaceholder', '.typicode.com'].join(''),
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  },
  test: yaffaTestConfig()
});