export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },

  modules: ['@nuxt/ui'],

  components: [{ path: '~/components', pathPrefix: false }],

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'light',
    fallback: 'light',
  },

  runtimeConfig: {
    apiProxyTarget:
      process.env.NUXT_API_PROXY_TARGET ?? process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE ?? '/api/v1',
      wsPath: process.env.NUXT_PUBLIC_WS_PATH ?? '/ws/traffic',
      mainOrigin: process.env.NUXT_PUBLIC_MAIN_ORIGIN ?? 'http://localhost:3000',
    },
  },

  nitro: {
    devProxy: {
      '/api': {
        target: `${process.env.NUXT_API_PROXY_TARGET ?? process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'}/api`,
        changeOrigin: true,
      },
      '/ws': {
        target: `${process.env.NUXT_API_PROXY_TARGET ?? process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'}/ws`,
        changeOrigin: true,
        ws: true,
      },
      '/uploads': {
        target: `${process.env.NUXT_API_PROXY_TARGET ?? process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'}/uploads`,
        changeOrigin: true,
      },
    },
  },

  app: {
    head: {
      title: 'SalonLive Shop — Local Salon Products & Pay-at-Shop Pickup',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#203D32' },
        {
          name: 'description',
          content:
            'Discover trusted salon hair care & grooming products nearby, see live salon wait status, and reserve for cash pickup at shop.',
        },
      ],
    },
  },
});
