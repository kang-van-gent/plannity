import tailwindcss from '@tailwindcss/vite'
import { OFFLINE_HTML } from './server/offline-page'
import { PWA_MANIFEST } from './server/pwa-manifest'

/** FNV-1a: a short content hash for the offline page's precache revision. */
const revisionOf = (text: string) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) } return (h >>> 0).toString(16) }

// Applied before first paint so there is no flash of the wrong theme or of
// not-yet-animated content. Kept tiny and dependency free on purpose.
const bootScript = `(function(){try{
var d=document.documentElement;
var m=document.cookie.match(/(?:^|; )plannity-theme=([^;]+)/);
var p=m?decodeURIComponent(m[1]):'system';
var dark=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
if(dark){d.classList.add('dark');d.style.colorScheme='dark'}
if(!matchMedia('(prefers-reduced-motion: reduce)').matches){d.classList.add('js-anim');setTimeout(function(){d.classList.add('anim-fallback')},3500)}
}catch(e){}})()`

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  modules: ['@vite-pwa/nuxt'],

  // Installable app (PWA). The service worker only caches the app's own build files, icons and
  // fonts. Pages and every /api call always go to the network (they carry account data and
  // payment links), with the /offline page shown when there is no connection.
  pwa: {
    registerType: 'autoUpdate',
    manifest: PWA_MANIFEST,
    generateSW: {
      // SSR pages are never served from cache: no app-shell fallback for navigations.
      navigateFallback: null,
      // Precache only what the offline page needs; app files are cached as they're used (light on mobile data).
      globPatterns: ['brand/pwa-192.png'],
      // /offline is a server route (server/routes/offline.get.ts), added here with a content-based revision.
      // Nuxt's build-metadata JSON isn't needed offline, so it isn't precached.
      manifestTransforms: [async (entries) => ({
        manifest: [
          ...entries.filter((e) => !e.url.startsWith('_nuxt/builds/')),
          { url: '/offline', revision: revisionOf(OFFLINE_HTML), size: OFFLINE_HTML.length },
        ],
        warnings: [],
      })],
      cleanupOutdatedCaches: true,
      // New versions take over at once (registerType autoUpdate), so the offline page works from the first visit.
      clientsClaim: true,
      skipWaiting: true,
      runtimeCaching: [
        // Pages: network only; offline → the precached offline page.
        { urlPattern: ({ request }) => request.mode === 'navigate', handler: 'NetworkOnly', options: { precacheFallback: { fallbackURL: '/offline' } } },
        // Build files have content hashes in their names: safe to serve from cache.
        { urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/_nuxt/'), handler: 'CacheFirst', options: { cacheName: 'app-build', expiration: { maxEntries: 250, maxAgeSeconds: 60 * 60 * 24 * 30 }, cacheableResponse: { statuses: [200] } } },
        { urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i, handler: 'StaleWhileRevalidate', options: { cacheName: 'google-fonts-css' } },
        { urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i, handler: 'CacheFirst', options: { cacheName: 'google-fonts', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } } },
      ],
    },
    client: { installPrompt: true },
    // Off in `nuxt dev` so hot reload never fights a service worker; test with a production build.
    devOptions: { enabled: false },
  },
  // `nuxt dev` has no PWA build, so serve the same manifest there: a phone installing from a dev or
  // tunnel URL then gets a real standalone app instead of a bookmark that opens with a URL bar.
  $development: {
    serverHandlers: [{ route: '/manifest.webmanifest', handler: '~~/server/dev/manifest.ts' }],
  },
  vite: {
    plugins: [tailwindcss()],
  },

  runtimeConfig: {
    // Server-only. Used by the BFF proxy in server/api when dataSource = 'strapi'.
    strapiUrl: 'http://localhost:1337',
    // Browser-reachable Strapi URL for social sign-in redirects (defaults to strapiUrl).
    strapiPublicUrl: '',
    // SEO tools. Normally set in Strapi (Content Manager → Site settings); these
    // env values (NUXT_GOOGLE_ANALYTICS_ID / NUXT_GOOGLE_SITE_VERIFICATION) are only a fallback.
    googleAnalyticsId: '',
    googleTagManagerId: '',
    googleSiteVerification: '',
    public: {
      /** 'mock' (default, in-browser demo data) or 'strapi' (BFF proxy to the Strapi API). */
      dataSource: 'mock',
      siteUrl: 'http://localhost:3000',
      creditPriceSatang: 1000,
      trialCredits: 3,
      contactEmail: 'hello@plannity.example',
      /** Locked for now; set NUXT_PUBLIC_FEATURE_AI_GENERATE / NUXT_PUBLIC_FEATURE_PROMOTE=true to open. */
      featureAiGenerate: false,
      featurePromote: false,
      /**
       * CampBoard & Creator Workspace. '' = follow Strapi (App settings → campboardEnabled;
       * always on in the demo backend). 'true' / 'false' force it, e.g. for local testing.
       */
      featureCampboard: '',
      /** Post images (must match the backend's CONTENT_IMAGE_MAX_MB / CONTENT_IMAGE_MAX_COUNT). */
      imageMaxMb: 10,
      imageMaxCount: 10,
      /** Seats per brand shown on the landing page (keep in sync with the backend's TEAM_DEFAULT_SEATS). */
      teamSeats: 5,
      /** Where Strapi serves uploaded media (relative /uploads URLs are resolved against it). */
      mediaBaseUrl: '',
      /** Demo-mode payee. With Strapi, the server's PROMPTPAY_ID / PROMPTPAY_NAME are used (sent on each order). */
      promptpayId: '0968870831',
      promptpayName: 'Supachai Van Gent',
      /** Terms of Service effective date (YYYY-MM-DD). Empty = still a draft: labelled as such and not indexed. */
      legalTermsEffectiveDate: '',
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'th' },
      titleTemplate: '%s | Plannity',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content' },
        // Status bar = the app's background, so an installed app has no coloured strip above the header.
        // useTheme() keeps these in step with the chosen light/dark theme.
        { name: 'theme-color', content: '#f3f1fa', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#0a0816', media: '(prefers-color-scheme: dark)' },
        // Home-screen app on iOS (it ignores most of the web manifest).
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Plannity' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      ],
      link: [
        // Static so client-rendered pages (/app, /admin) have it in their first HTML too.
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/png', href: '/brand/favicon-64.png' },
        // Solid background: iOS fills transparent icon areas with black.
        { rel: 'apple-touch-icon', href: '/brand/apple-touch-icon-pwa.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
        },
      ],
      script: [{ innerHTML: bootScript, tagPosition: 'head' }],
    },
  },

  routeRules: {
    // The user panel is a client-rendered app and must never be indexed.
    '/app': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    '/app/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    // Staff console: client-rendered like the app, never indexed, never cached.
    '/admin': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' } },
    '/admin/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
    // Mobile payment hand-off: the token in the URL is a credential — never cached, indexed or sent as a referrer.
    // Public campaign links (discovery spec §6): shareable by the brand, still never indexed.
    '/c/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    '/pay/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } },
    // Growth spec §4: the public campaign page is server-rendered so Facebook / LINE previews get its
    // Open Graph tags (public-safe fields only); like /c/** it is shared by link, never indexed.
    '/campaign/**': { headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    '/campaign/*/apply': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' } },
    // Growth spec §6: the Agency review portal. The first URL holds a one-time link secret, then applicant data:
    // client-rendered, never cached, indexed or sent as a referrer.
    '/review': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } },
    '/review/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } },
  },

  typescript: {
    strict: true,
  },
})
