import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync } from 'fs';

const copyInterceptor = {
  name: 'copy-interceptor',
  closeBundle() {
    copyFileSync(
      resolve(__dirname, 'src/content/interceptor.js'),
      resolve(__dirname, 'dist/interceptor.js'),
    );
  },
};

export default defineConfig({
  plugins: [react(), copyInterceptor],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content/walmart.tsx'),
      name: 'YetiWalmart',
      formats: ['iife'],
      fileName: () => 'walmart.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
