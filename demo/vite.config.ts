/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { YaffaPlugin, yaffaTestConfig } from '@leroidespoissons/yaffa/vite';
import { mockBackendPlugin } from './mock-server';

export default defineConfig({
  plugins: [
    YaffaPlugin({ apiSchema: './openapi.json', syncApiOnDev: true }),
    mockBackendPlugin()
  ],
  optimizeDeps: {
    exclude: ['@leroidespoissons/yaffa']
  },
  test: yaffaTestConfig()
});
