import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const root = fileURLToPath(new URL('./app', import.meta.url))

/** GitHub Pages cannot send COOP/COEP, so threaded WASM (SharedArrayBuffer) is unavailable. */
function piperSingleThread(): Plugin {
  return {
    name: 'piper-single-thread',
    transform(code, id) {
      if (!id.includes('piper-tts-web') || !code.includes('hardwareConcurrency')) return null
      return code.replaceAll('navigator.hardwareConcurrency', '1')
    },
  }
}

export default defineConfig({
  root,
  base: '/intentjot/',
  publicDir: 'public',
  plugins: [
    react(),
    tailwindcss(),
    piperSingleThread(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2,webmanifest}'],
        globIgnores: ['**/assets/opt/**', '**/*.wasm'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/intentjot/index.html',
        navigateFallbackDenylist: [/^\/intentjot\/assets\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ['sw-update.js'],
        runtimeCaching: [
          {
            urlPattern: /\/intentjot\/assets\/opt\/.*\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'intentjot-optional',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/(huggingface\.co|.*\.hf\.co|cdn-lfs\.huggingface\.co)\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'intentjot-voices',
              expiration: { maxEntries: 40 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@diffusionstudio\/piper-wasm/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'intentjot-piper-wasm',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/onnxruntime-web\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'intentjot-ort',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        chunkFileNames(info) {
          const id = info.facadeModuleId ?? ''
          const bits = `${info.name ?? ''} ${id}`
          if (bits.includes('piper') || bits.includes('onnxruntime') || bits.includes('lamejs') || bits.includes('mp3') || bits.includes('office')) {
            return 'assets/opt/[name]-[hash].js'
          }
          return 'assets/[name]-[hash].js'
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  preview: {
    host: '127.0.0.1',
    port: 4176,
    strictPort: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5176,
  },
})
