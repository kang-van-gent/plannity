// GET /api/features — product switches that are managed in Strapi (App settings),
// so turning a feature on or off needs no redeploy. Cached for 30 seconds.
//   campboard: App settings → campboardEnabled (Strapi GET /api/campboard/status).
// In the demo backend (mock) CampBoard is always available.
export default defineCachedEventHandler(async (event): Promise<{ campboard: boolean }> => {
  if (!isStrapi(event)) return { campboard: true }
  try {
    const res = await $fetch<{ data?: { enabled?: boolean } }>(`${strapiBase(event)}/api/campboard/status`, { headers: { accept: 'application/json', ...traceHeaders(event) } })
    return { campboard: res?.data?.enabled === true }
  } catch {
    return { campboard: false } // Strapi down or older API: keep it hidden
  }
}, { maxAge: 30, swr: true, name: 'features', getKey: () => 'v1' })
