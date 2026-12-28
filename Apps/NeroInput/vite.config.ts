import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const sharedDir = path.resolve(rootDir, '../../Shared/src');

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: [
      { find: /^fflate$/, replacement: path.join(rootDir, 'node_modules/fflate/esm/browser.js') },
      { find: /^@nero\/platform\/theme\.css$/, replacement: path.join(sharedDir, 'theme.css') },
      { find: /^@nero\/platform$/, replacement: path.join(sharedDir, 'index.ts') },
      { find: /^@nero\/gaming\/theme\.css$/, replacement: path.join(sharedDir, 'gaming/theme.css') },
      { find: /^@nero\/gaming$/, replacement: path.join(sharedDir, 'gaming/index.ts') },
    ],
  },
  optimizeDeps: {
    exclude: ['@nero/platform', '@nero/gaming'],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
  },
});
