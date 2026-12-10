// GET /api/theme — the brand palette super admins set in /admin/design (Strapi GET /api/design/theme).
// Cached for 30 seconds. Demo backend, or Strapi down / older API: null, and the built-in colours apply.
export default defineCachedEventHandler(async (event) => {
  if (!isStrapi(event)) return null
  const res = await $fetch<{ data?: { colors?: Record<string, string>; custom?: boolean; version?: number } }>(`${strapiBase(event)}/api/design/theme`, { headers: { accept: 'application/json', ...traceHeaders(event) } }).catch(() => null)
  const d = res?.data
  return d?.colors && typeof d.colors === 'object' ? { colors: d.colors, custom: Boolean(d.custom), version: Number(d.version ?? 0) } : null
}, { maxAge: 30, swr: true, name: 'theme', getKey: () => 'v1' })
