import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: '/VKORN/',
  build: {
    outDir: 'www',
    emptyOutDir: true
  }
});
