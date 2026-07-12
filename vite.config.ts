import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'images/**/*.svg'],
      manifest: {
        name: 'Carta Offline',
        short_name: 'Carta',
        description: 'Menú y pedidos offline-first para pequeños negocios de comida',
        theme_color: '#1a5f4a',
        background_color: '#f6f3ee',
        display: 'standalone',
        lang: 'es',
        start_url: '/',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Con react-router, /admin y /menu/:slug no son archivos reales. Sin
        // conexión el service worker tiene que responderlas con index.html para
        // que el router las resuelva — es el equivalente offline del rewrite
        // que hace Vercel cuando sí hay red.
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'menu-images',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
    }),
  ],
})
