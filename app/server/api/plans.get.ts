// GET /api/plans — the public plan catalog (tiers, add-on and credit prices) that platform staff
// manage in /admin/pricing (Strapi GET /api/billing/catalog). Cached briefly (PLANS_CACHE_SECONDS);
// a staff price change clears the cache right away (server/utils/plans-cache.ts).
// Demo backend, or Strapi down / older API: null, and the app uses its built-in price list.
export default defineCachedEventHandler(async (event) => {
  if (!isStrapi(event)) return null
  const res = await $fetch<{ data?: unknown }>(`${strapiBase(event)}/api/billing/catalog`, { headers: { accept: 'application/json', ...traceHeaders(event) } }).catch(() => null)
  const d = res?.data as { plans?: unknown[]; names?: object; basePlan?: string } | undefined
  return d && Array.isArray(d.plans) && d.plans.length && d.names && d.basePlan ? d : null
}, { maxAge: PLANS_CACHE_SECONDS, swr: false, name: 'plans', getKey: () => 'v1' })
