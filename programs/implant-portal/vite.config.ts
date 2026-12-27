import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'תכנון שתלים – ד"ר דודו יגודייב',
        short_name: 'תכנון שתלים',
        description: 'שליחת מקרים לתכנון שתלים וקבלת תוכנית מסומנת',
        lang: 'he',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#0f4c81',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        // Android: lets clinics share files from WhatsApp/Gallery into the app
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'files', accept: ['image/*', 'application/pdf', 'application/zip', '*/*'] }] }
        }
      } as any,
      workbox: {
        // Pages always come from the network first, so updates reach clinics without clearing cache
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/share-target/, /^\/__/],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ['share-target-sw.js']
      }
    })
  ],
  build: { chunkSizeWarningLimit: 2000 }
});
