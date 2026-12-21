import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  base: './',
  build: {
    copyPublicDir: false,
    rollupOptions: { input: { guide: 'index.html', sample: 'sample.html' } },
  },
  server: { host: '127.0.0.1' },
  test: { include: ['tests/**/*.spec.ts'] },
})
