/// <reference types="vitest" />
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: ['es2020', 'edge80', 'firefox78', 'chrome80', 'safari13.1', 'ios13.1'],
        changeOrigin: true,
      },
      '/tmdb-img': {
        target: ['es2020', 'edge80', 'firefox78', 'chrome80', 'safari13.1', 'ios13.1'],
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/tmdb-img/, ''),
      },
    },
  },
  build: {
    target: ['es2020', 'edge80', 'firefox78', 'chrome80', 'safari13.1', 'ios13.1'], 'chrome87', 'edge88', 'firefox78', 'safari14'],
    cssTarget: ['chrome87', 'edge88', 'firefox78', 'safari14'],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: 'vendor-three-core', test: /node_modules[\\/]three[\\/].*three\.core/, priority: 30 },
            { name: 'vendor-three', test: /node_modules[\\/]three[\\/]/, priority: 20 },
            { name: 'vendor-motion', test: /node_modules[\\/](framer-motion|motion)[\\/]/, priority: 20 },
            { name: 'vendor-gsap', test: /node_modules[\\/](gsap|@gsap)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  test: {
    include: ['tests/**/*.test.js', 'tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.gemini/**', '**/security-audit-skill/**'],
    testTimeout: 60000,
  },
})