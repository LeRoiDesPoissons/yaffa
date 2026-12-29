import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    'core/index': 'src/core/index.ts',
    'router/index': 'src/router/index.ts',
    'store/index': 'src/store/index.ts',
    'http/index': 'src/http/index.ts',
    'ws/index': 'src/ws/index.ts',
    'forms/index': 'src/forms/index.ts',
    'testing/index': 'src/testing/index.ts',
    'compiler/vite-plugin': 'src/compiler/index.ts',
    'cli/index': 'src/cli/index.ts',
    'lsp/index': 'src/lsp/index.ts'
  },
  format: ['esm'],
  fixedExtension: false,
  dts: true,
  clean: true,
  treeshake: false,
  sourcemap: true,
  deps: {
    neverBundle: [
      'vite',
      'typescript',
      '@typescript/typescript6',
      'ts-morph',
      'vscode-languageserver',
      'vscode-languageserver/node',
      'vscode-languageserver-textdocument',
      '@babel/parser',
      '@babel/traverse',
      '@babel/generator',
      '@babel/types'
    ]
  }
});
