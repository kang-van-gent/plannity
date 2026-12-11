// The web app manifest, shared by the PWA build (nuxt.config) and the dev-only route
// (server/dev/manifest.ts). theme/background = the app's light background, so the status bar
// and splash screen blend into the app instead of showing a coloured bar.
// `display: standalone` + `scope: '/'`: every page of the site opens inside the app, no URL bar.
export const PWA_MANIFEST = {
  id: '/app',
  name: 'Plannity',
  short_name: 'Plannity',
  description: 'วางแผนคอนเทนต์ หางานครีเอเตอร์ และจัดการแคมเปญในที่เดียว',
  lang: 'th',
  start_url: '/app?source=pwa',
  scope: '/',
  display: 'standalone' as const,
  orientation: 'portrait' as const,
  theme_color: '#f3f1fa',
  background_color: '#f3f1fa',
  categories: ['business', 'productivity', 'social'],
  icons: [
    { src: '/brand/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/brand/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/brand/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  shortcuts: [
    { name: 'หางาน', short_name: 'หางาน', url: '/app/campboard', icons: [{ src: '/brand/pwa-192.png', sizes: '192x192' }] },
    { name: 'งานของฉัน', short_name: 'งานของฉัน', url: '/app/campaigns', icons: [{ src: '/brand/pwa-192.png', sizes: '192x192' }] },
    { name: 'ปฏิทิน', short_name: 'ปฏิทิน', url: '/app/calendar', icons: [{ src: '/brand/pwa-192.png', sizes: '192x192' }] },
  ],
}
