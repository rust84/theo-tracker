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
        theme_color: '#fdf6ec',
        background_color: '#fdf6ec',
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
    // Apply stylesheets in jsdom so CSS-driven visibility (the `hidden`
    // wrapper that parks the log grid while a sheet is open) affects
    // accessibility-tree queries the way it does in a real browser.
    css: true,
  },
})
