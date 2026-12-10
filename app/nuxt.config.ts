import tailwindcss from '@tailwindcss/vite'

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
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#6C4CF5' },
      ],
      link: [
        { rel: 'icon', type: 'image/png', href: '/brand/favicon-64.png' },
        { rel: 'apple-touch-icon', href: '/brand/apple-touch-icon.png' },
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
    '/pay/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } },
  },

  typescript: {
    strict: true,
  },
})
