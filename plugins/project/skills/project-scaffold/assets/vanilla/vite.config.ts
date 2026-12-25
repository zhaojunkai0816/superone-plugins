/// <reference types="vitest/config" />
import path from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    port: 8000,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  // 多页面：按页面清单补 build.rollupOptions.input，每页一个 HTML 入口
  // build: { rollupOptions: { input: { main: path.resolve(__dirname, 'index.html') } } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    css: false,
    coverage: {
      reporter: ['text', 'json', 'lcov'],
      include: ['src/**'],
      exclude: ['src/styles/generated/**'],
    },
  },
})