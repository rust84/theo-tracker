import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        navigateFallbackDenylist: [/^\/api\//, /^\/auth\//],
      },
      manifest: {
        name: 'Theo',
        short_name: 'Theo',
        display: 'standalone',
        start_url: '/',
        theme_color: '#16a34a',
        background_color: '#ffffff',
      },
      pwaAssets: {
        image: 'public/icon.svg',
        preset: 'minimal-2023',
        injectThemeColor: false,
      },
    }),
  ],
  preview: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/auth': 'http://localhost:8787',
    },
  },
  test: {
    setupFiles: ['./test/setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
