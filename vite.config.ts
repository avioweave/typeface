import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'dev',
  plugins: [react()],
  server: {
    port: 4173,
  },
  preview: {
    port: 4173,
  },
  build: {
    outDir: '../showcase-static',
    emptyOutDir: true,
    // Never inline font binaries. Inlined faces defeat unicode-range subsetting,
    // bloat the render-blocking CSS, and cannot be verified against the deployed site.
    assetsInlineLimit: (filePath: string) => (/\.woff2?$/.test(filePath) ? false : undefined),
  },
});
