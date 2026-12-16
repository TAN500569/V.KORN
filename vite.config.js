import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: '/V.KORN/',
  build: {
    outDir: 'www',
    emptyOutDir: true
  }
});
