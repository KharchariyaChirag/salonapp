export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },

  modules: ['@nuxt/ui', '@pinia/nuxt', '@vite-pwa/nuxt'],

  components: [{ path: '~/components', pathPrefix: false }],

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'light',
    fallback: 'light',
  },

  runtimeConfig: {
    apiProxyTarget: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE ?? '/api/v1',
      wsPath: process.env.NUXT_PUBLIC_WS_PATH ?? '/ws/traffic',
    },
  },

  nitro: {
    devProxy: {
      '/api': {
        target: `${process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'}/api`,
        changeOrigin: true,
      },
      '/ws': {
        target: `${process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'}/ws`,
        changeOrigin: true,
        ws: true,
      },
    },
  },

  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      name: 'SalonLive',
      short_name: 'SalonLive',
      description: 'Friendly salon earnings & live walk-in traffic tracker',
      theme_color: '#203D32',
      background_color: '#F7F6F2',
      display: 'standalone',
      start_url: '/',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
      ],
    },
    generateSW: {
      globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
      // Never cache financial API responses or live traffic snapshots
      navigateFallbackDenylist: [/^\/api\//, /^\/ws\//],
      runtimeCaching: [],
    },
  },

  app: {
    head: {
      title: 'SalonLive',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#203D32' },
      ],
    },
  },
});
