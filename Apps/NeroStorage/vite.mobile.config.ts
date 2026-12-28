import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const sharedDir = path.resolve(rootDir, '../../Shared/src');

export default defineConfig({
  base: './',
  resolve: {
    alias: [
      { find: /^@nero\/platform\/theme\.css$/, replacement: path.join(sharedDir, 'theme.css') },
      { find: /^@nero\/platform$/, replacement: path.join(sharedDir, 'index.ts') },
      { find: /^@nero\/gaming\/theme\.css$/, replacement: path.join(sharedDir, 'gaming/theme.css') },
      { find: /^@nero\/gaming$/, replacement: path.join(sharedDir, 'gaming/index.ts') },
    ],
  },
  build: {
    outDir: 'dist-mobile',
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
