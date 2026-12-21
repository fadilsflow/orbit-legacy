import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';

const desktop = 'apps/desktop/src';

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(desktop, 'main/index.ts'),
          runtime: resolve('packages/runtime/src/index.ts'),
        },
      },
    },
  },
  preload: {
    build: { rollupOptions: { input: resolve(desktop, 'preload/index.ts') } },
  },
  renderer: {
    plugins: [tailwindcss()],
    root: resolve(desktop, 'renderer'),
    build: {
      rollupOptions: { input: resolve(desktop, 'renderer/index.html') },
    },
    server: { host: '127.0.0.1', hmr: false },
  },
});
