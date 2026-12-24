import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * The token that can write to the repository sits in this browser's storage, so
 * the page may only run its own code and only talk to GitHub. GitHub Pages cannot
 * send headers, hence the meta tag. Builds only: the dev server needs inline scripts.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
  };
}

// On a GitHub Pages project site the app is served from /<repo>/, so the CI
// workflow passes BASE_PATH. Locally it is just /.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // The deploy workflow passes the release version; any other build is "dev".
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || 'dev') },
  plugins: [
    preact(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Spoolhive',
        short_name: 'Spoolhive',
        description: 'What filament you own, what is loaded, and what is still sealed.',
        theme_color: '#101114',
        background_color: '#101114',
        display: 'standalone',
        orientation: 'portrait',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json}'],
        // Never cache writes or the inventory read - those must hit the network
        // and fall back to our own localStorage copy instead.
        navigateFallbackDenylist: [/^\/api/],
        runtimeCaching: [],
      },
    }),
  ],
});
