import { OFFLINE_HTML } from '../offline-page'

// GET /offline: precached by the service worker and shown when a page can't load without a connection.
export default defineEventHandler((event) => {
  setResponseHeaders(event, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=0, must-revalidate' })
  return OFFLINE_HTML
})
