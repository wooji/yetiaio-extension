import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, existsSync, readdirSync } from 'fs';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'copy-extension-assets',
      closeBundle() {
        copyFileSync('manifest.json', 'dist/manifest.json');
        const iconSrc = 'public/icons';
        const iconDst = 'dist/icons';
        if (!existsSync(iconDst)) mkdirSync(iconDst, { recursive: true });
        if (existsSync(iconSrc)) {
          readdirSync(iconSrc).forEach((f) => copyFileSync(`${iconSrc}/${f}`, `${iconDst}/${f}`));
        }
      },
    },
  ],
  root: 'src',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        panel: resolve(__dirname, 'src/panel/index.html'),
        settings: resolve(__dirname, 'src/settings/index.html'),
        background: resolve(__dirname, 'src/background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === 'background') return 'background.js';
          if (chunk.name === 'content') return 'content.js';
          return 'assets/[name]-[hash].js';
        },
        assetFileNames: (asset) => {
          if (asset.name?.endsWith('.css')) return 'assets/panel.css';
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
});
