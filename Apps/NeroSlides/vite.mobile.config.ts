import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const sharedDir = path.resolve(rootDir, '../../Shared/src');

// Android-Build: eine einzelne, eigenständige index.html (kein Server, kein Netz).
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: [
      { find: '@nero/platform/theme.css', replacement: path.join(sharedDir, 'theme.css') },
      { find: '@nero/platform', replacement: path.join(sharedDir, 'index.ts') },
      // Shared liegt außerhalb des App-Ordners; fflate aus den App-Abhängigkeiten auflösen.
      { find: /^fflate$/, replacement: path.join(rootDir, 'node_modules/fflate/esm/browser.js') },
    ],
  },
  build: {
    outDir: 'dist-mobile',
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    modulePreload: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
