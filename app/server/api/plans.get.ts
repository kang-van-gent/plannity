// GET /api/plans — the public plan catalog (tiers, add-on and credit prices) that platform staff
// manage in /admin/pricing (Strapi GET /api/billing/catalog). Cached for 30 seconds.
// Demo backend, or Strapi down / older API: null, and the app uses its built-in price list.
export default defineCachedEventHandler(async (event) => {
  if (!isStrapi(event)) return null
  const res = await $fetch<{ data?: unknown }>(`${strapiBase(event)}/api/billing/catalog`, { headers: { accept: 'application/json', ...traceHeaders(event) } }).catch(() => null)
  const d = res?.data as { plans?: unknown[]; names?: object; basePlan?: string } | undefined
  return d && Array.isArray(d.plans) && d.plans.length && d.names && d.basePlan ? d : null
}, { maxAge: 30, swr: true, name: 'plans', getKey: () => 'v1' })
