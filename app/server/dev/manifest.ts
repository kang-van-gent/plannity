import { PWA_MANIFEST } from '../pwa-manifest'

// Dev only (registered under $development in nuxt.config): production serves the generated file.
export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'application/manifest+json')
  return PWA_MANIFEST
})
