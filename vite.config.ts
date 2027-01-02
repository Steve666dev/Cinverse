import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import browserslist from 'browserslist'
import { browserslistToTargets } from 'lightningcss'
import { fileURLToPath, URL } from 'node:url'

const cssTargets = browserslistToTargets(browserslist())

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiProxyTarget =
    process.env.API_PROXY_TARGET || env.API_PROXY_TARGET || 'https://cinverse-six.vercel.app'

  return {
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  css: {
    transformer: 'lightningcss',
    lightningcss: {
      targets: cssTargets,
    },
  },
  server: {
    allowedHosts: ['.vercel.run'],
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
      '/tmdb-img': {
        target: 'https://image.tmdb.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/tmdb-img/, ''),
      },
    },
  },
  preview: {
    allowedHosts: ['.vercel.run'],
  },
  build: {
    target: ['es2020', 'chrome100', 'edge100', 'firefox100', 'safari15.4'],
    cssMinify: 'lightningcss',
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
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 60000,
  },
  }
})
